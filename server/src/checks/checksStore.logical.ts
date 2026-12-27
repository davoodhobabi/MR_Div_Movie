import { openMysql } from '../db/mysql.logical.ts';
import { checkOrigin, runServerChecks } from './checks.logical.ts';
import type { CheckResult, CheckRun } from './checks.type.ts';

let ready = false;
let running: Promise<CheckRun> | null = null;

function asResults(raw: unknown): CheckResult[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CheckResult[]) : [];
  } catch {
    return [];
  }
}

function asRun(row: Record<string, unknown>): CheckRun {
  return {
    id: Number(row.id),
    ok: Number(row.ok) === 1,
    origin: String(row.origin || ''),
    results: asResults(row.report_json),
    createdAt: Number(row.created_at || 0),
  };
}

export async function ensureChecksDb() {
  if (ready) return;
  const db = openMysql();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS check_runs (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      ok TINYINT NOT NULL,
      origin VARCHAR(255) NOT NULL,
      report_json TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `);
  ready = true;
}

export async function saveCheckRun(results: CheckResult[]) {
  await ensureChecksDb();
  const db = openMysql();
  const ok = results.every((item) => item.ok) ? 1 : 0;
  const createdAt = Date.now();
  const result = await db.run(
    `INSERT INTO check_runs (ok, origin, report_json, created_at) VALUES (?, ?, ?, ?)`,
    ok,
    checkOrigin(),
    JSON.stringify(results),
    createdAt,
  );
  return {
    id: result.lastInsertRowid,
    ok: ok === 1,
    origin: checkOrigin(),
    results,
    createdAt,
  } satisfies CheckRun;
}

export async function listCheckRuns(limit = 20) {
  await ensureChecksDb();
  const db = openMysql();
  const rows = await db.all(`SELECT * FROM check_runs ORDER BY id DESC LIMIT ?`, limit);
  return rows.map(asRun);
}

export async function latestCheckRun() {
  const items = await listCheckRuns(1);
  return items[0] || null;
}

export async function runAndStoreChecks() {
  if (running) return running;
  running = (async () => {
    const results = await runServerChecks();
    return saveCheckRun(results);
  })().finally(() => {
    running = null;
  });
  return running;
}
