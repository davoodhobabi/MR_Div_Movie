const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null) process.env[key] = value;
  }
}

loadEnvFile(path.join(ROOT, '.env'));
loadEnvFile(path.join(ROOT, 'host', '.env'));

const { openMysql } = require('../host/mysqlDb.cjs');
const { openCatalogDb } = require('../host/catalogDb.cjs');
const { ensureAuthDb } = require('../host/authDb.cjs');

const CATALOG_TABLES = [
  'catalog_state',
  'items',
  'title_meta',
  'folder_episodes',
  'people',
];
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

function sqliteTables(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name);
}

function copyTable(sqlite, mysql, table, batchSize) {
  if (!sqliteTables(sqlite).includes(table)) {
    console.log(`skip ${table} (missing in sqlite)`);
    return;
  }
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all().map((col) => col.name);
  if (!cols.length) return;
  const colList = cols.map((name) => `\`${name}\``).join(',');
  const placeholders = cols.map(() => '?').join(',');
  const updates = cols.map((name) => `\`${name}\`=VALUES(\`${name}\`)`).join(',');
  const insert = `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates}`;
  const stmt = mysql.prepare(insert);
  const total = Number(sqlite.prepare(`SELECT COUNT(*) AS c FROM \`${table}\``).get().c || 0);
  let offset = 0;
  while (offset < total) {
    const rows = sqlite
      .prepare(`SELECT * FROM \`${table}\` LIMIT ? OFFSET ?`)
      .all(batchSize, offset);
    for (const row of rows) {
      stmt.run(...cols.map((name) => (row[name] === undefined ? null : row[name])));
    }
    offset += rows.length;
    if (offset === rows.length || offset % 2000 < batchSize) {
      console.log(`${table}: ${offset}/${total}`);
    }
    if (!rows.length) break;
  }
  console.log(`${table}: done (${total})`);
}

function main() {
  openCatalogDb().close();
  ensureAuthDb();
  const mysql = openMysql();
  const catalogPath = path.join(ROOT, 'private', 'catalog.sqlite');
  const authPath = path.join(ROOT, 'private', 'auth.sqlite');
  const catalogSqlite = new DatabaseSync(catalogPath, { readOnly: true });
  const authSqlite = new DatabaseSync(authPath, { readOnly: true });
  for (const table of CATALOG_TABLES) {
    const batch = table === 'items' || table === 'title_meta' ? 25 : 100;
    copyTable(catalogSqlite, mysql, table, batch);
  }
  for (const table of AUTH_TABLES) {
    copyTable(authSqlite, mysql, table, 100);
  }
  catalogSqlite.close();
  authSqlite.close();
  mysql.close();
  console.log('sqlite → mysql copy finished');
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
process.exit(0);