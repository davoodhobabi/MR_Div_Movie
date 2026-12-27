import { ensureAuthDb } from '../auth/authDb.ts';
import { ensureSupportDb } from '../support/support.logical.ts';
import { ensureChecksDb } from '../checks/checksStore.logical.ts';
import { ensurePushDb } from '../push/push.logical.ts';
import { openCatalogDb } from './catalogDb.ts';
import { openMysql } from './mysql.logical.ts';
import type { MigrateStatus, TableStatus } from './migrate.type.ts';

export const REQUIRED_TABLES = [
  'catalog_state',
  'items',
  'title_meta',
  'folder_episodes',
  'people',
  'users',
  'otp_codes',
  'phone_guards',
  'refresh_tokens',
  'device_pairs',
  'favorites',
  'progress',
  'rate_events',
  'support_messages',
  'check_runs',
  'push_tokens',
  'push_messages',
  'push_reads',
] as const;

export async function migrateSchema() {
  const catalog = await openCatalogDb();
  await catalog.close();
  await ensureAuthDb();
  await ensureSupportDb();
  await ensureChecksDb();
  await ensurePushDb();
}

export async function readMigrateStatus(): Promise<MigrateStatus> {
  const db = openMysql();
  const database = String(process.env.MYSQL_DATABASE || '');
  const existing = await db.all(
    'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()',
  );
  const names = new Set(existing.map((row) => String(row.name)));
  const tables: TableStatus[] = [];
  const missing: string[] = [];
  for (const name of REQUIRED_TABLES) {
    if (!names.has(name)) {
      missing.push(name);
      continue;
    }
    const row = await db.get(`SELECT COUNT(*) AS c FROM \`${name}\``);
    tables.push({ name, rows: Number(row?.c || 0) });
  }
  return {
    ok: missing.length === 0,
    database,
    tables,
    missing,
  };
}
