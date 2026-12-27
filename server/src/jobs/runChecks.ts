import { loadEnv } from '../env.logical.ts';
import { formatCheckReport } from '../checks/checks.logical.ts';
import { runAndStoreChecks } from '../checks/checksStore.logical.ts';
import { closeMysql } from '../db/mysql.logical.ts';

loadEnv();

try {
  const run = await runAndStoreChecks();
  const report = formatCheckReport(run.results);
  console.log(report.text);
  if (!report.ok) process.exit(1);
} finally {
  await closeMysql();
}
