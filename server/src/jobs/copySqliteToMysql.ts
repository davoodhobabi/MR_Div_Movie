import { Database } from 'bun:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, catalogDataDir } from '../env.logical.ts';
import { migrateSchema } from '../db/migrate.logical.ts';
import { closeMysql, openMysql } from '../db/mysql.logical.ts';
import type { CopyTableResult } from '../db/copySqlite.type.ts';

loadEnv();

const dryRun = process.argv.includes('--dry-run');

const CATALOG_TABLES = ['catalog_state', 'items', 'title_meta', 'folder_episodes', 'people'];
const AUTH_TABLES = [
  'users',
  'otp_codes',
  'phone_guards',
  'refresh_tokens',
  'device_pairs',
  'favorites',
  'progress',
  'rate_events',
];

function sqliteTables(db: Database) {
  return db
    .query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => String((row as { name: string }).name));
}

async function copyTable(
  sqlite: Database,
  table: string,
  batchSize: number,
): Promise<CopyTableResult> {
  const mysql = openMysql();
  if (!sqliteTables(sqlite).includes(table)) {
    return { table, sqlite: 0, mysql: 0, copied: 0, skipped: true };
  }
  const cols = sqlite
    .query(`PRAGMA table_info(${table})`)
    .all()
    .map((col) => String((col as { name: string }).name));
  const sqliteCount = Number(
    (sqlite.query(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number } | null)?.c || 0,
  );
  const mysqlCount = Number((await mysql.get(`SELECT COUNT(*) AS c FROM \`${table}\``))?.c || 0);
  if (dryRun || !cols.length) {
    return { table, sqlite: sqliteCount, mysql: mysqlCount, copied: 0, skipped: dryRun };
  }
  const colList = cols.map((name) => `\`${name}\``).join(',');
  const placeholders = cols.map(() => '?').join(',');
  const updates = cols.map((name) => `\`${name}\`=VALUES(\`${name}\`)`).join(',');
  const insert = `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates}`;
  const stmt = mysql.prepare(insert);
  let offset = 0;
  let copied = 0;
  while (offset < sqliteCount) {
    const rows = sqlite.query(`SELECT * FROM "${table}" LIMIT ? OFFSET ?`).all(batchSize, offset) as Record<
      string,
      unknown
    >[];
    for (const row of rows) {
      await stmt.run(
        ...cols.map((name) => {
          const value = row[name];
          if (value === undefined || value === null) return null;
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
            return value;
          }
          if (value instanceof Uint8Array) return value;
          return String(value);
        }),
      );
    }
    copied += rows.length;
    offset += rows.length;
    if (!rows.length) break;
  }
  const after = Number((await mysql.get(`SELECT COUNT(*) AS c FROM \`${table}\``))?.c || 0);
  return { table, sqlite: sqliteCount, mysql: after, copied, skipped: false };
}

async function main() {
  const dir = catalogDataDir();
  const catalogPath = path.join(dir, 'catalog.sqlite');
  const authPath = path.join(dir, 'auth.sqlite');
  if (!fs.existsSync(catalogPath) || !fs.existsSync(authPath)) {
    throw new Error(`SQLite files missing in ${dir}`);
  }
  if (!dryRun) await migrateSchema();
  const catalogSqlite = new Database(catalogPath, { readonly: true });
  const authSqlite = new Database(authPath, { readonly: true });
  const results: CopyTableResult[] = [];
  for (const table of CATALOG_TABLES) {
    const batch = table === 'items' || table === 'title_meta' ? 25 : 100;
    results.push(await copyTable(catalogSqlite, table, batch));
  }
  for (const table of AUTH_TABLES) {
    results.push(await copyTable(authSqlite, table, 100));
  }
  catalogSqlite.close();
  authSqlite.close();
  console.log(JSON.stringify({ dryRun, dir, results }, null, 2));
}

try {
  await main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
} finally {
  await closeMysql();
}
