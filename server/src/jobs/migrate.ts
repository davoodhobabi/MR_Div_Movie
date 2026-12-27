import { loadEnv } from '../env.logical.ts';
import { migrateSchema, readMigrateStatus } from '../db/migrate.logical.ts';
import { closeMysql } from '../db/mysql.logical.ts';

loadEnv();

const statusOnly = process.argv.includes('--status');

async function main() {
  if (!statusOnly) {
    await migrateSchema();
  }
  const status = await readMigrateStatus();
  console.log(JSON.stringify(status, null, 2));
  if (!status.ok) process.exit(1);
}

try {
  await main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
} finally {
  await closeMysql();
}
