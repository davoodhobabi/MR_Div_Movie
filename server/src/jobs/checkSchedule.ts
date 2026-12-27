import { latestCheckRun, runAndStoreChecks } from '../checks/checksStore.logical.ts';

const INTERVAL_MS = Number(process.env.CHECK_INTERVAL_MS || 4 * 60 * 60 * 1000);

function log(...args: unknown[]) {
  console.log(`[check-schedule ${new Date().toISOString()}]`, ...args);
}

async function tick() {
  try {
    const latest = await latestCheckRun();
    if (latest && Date.now() - latest.createdAt < INTERVAL_MS) return;
    const run = await runAndStoreChecks();
    log(run.ok ? 'ok' : 'failed', `id=${run.id}`);
  } catch (err) {
    log('error', err instanceof Error ? err.message : String(err));
  }
}

export function startCheckSchedule() {
  if (String(process.env.CHECK_AUTO || '1') === '0') {
    log('disabled');
    return;
  }
  void tick();
  setInterval(() => {
    void tick();
  }, Math.min(INTERVAL_MS, 15 * 60 * 1000));
}
