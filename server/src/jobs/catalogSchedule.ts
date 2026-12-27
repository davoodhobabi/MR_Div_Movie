import { spawnInherit } from '../proc/proc.logical.ts';
import { catalogDataDir } from '../db/catalogDb.ts';
import { bunBin } from '../runtime/bunBin.logical.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 6 * 60 * 60 * 1000;
const FIRST_DELAY_MS = 3 * 60 * 1000;
const INTERVAL_MS = Number(process.env.CATALOG_UPDATE_INTERVAL_MS || DAY_MS);


function dbDir() {
  return catalogDataDir();
}

function stampPath() {
  return path.join(dbDir(), 'catalog-auto-update.txt');
}

function lastRun() {
  try {
    const parsed = Date.parse(fs.readFileSync(stampPath(), 'utf8').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function markRun() {
  fs.mkdirSync(dbDir(), { recursive: true });
  fs.writeFileSync(stampPath(), new Date().toISOString());
}

let running = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function waitFor(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(runUpdate, ms);
  if (typeof timer.unref === 'function') timer.unref();
}

function schedule(failed: boolean) {
  if (process.env.CATALOG_AUTO_UPDATE === '0') return;
  const elapsed = Date.now() - lastRun();
  const wait = failed
    ? RETRY_MS
    : lastRun() === 0
      ? FIRST_DELAY_MS
      : Math.max(FIRST_DELAY_MS, INTERVAL_MS - elapsed);
  console.log(
    `[catalog-schedule] next update in ${Math.round(wait / 60000)} min`,
  );
  waitFor(wait);
}

function runUpdate() {
  if (process.env.CATALOG_AUTO_UPDATE === '0') return;
  if (running) return;
  running = true;
  const script = path.join(import.meta.dir, 'updateCatalog.ts');
  console.log('[catalog-schedule] starting', script);
  try {
    const child = spawnInherit([bunBin(), script], import.meta.dir);
    void child.exited.then((code: number) => {
      running = false;
      console.log('[catalog-schedule] finished', code);
      if (code === 0) markRun();
      schedule(code !== 0);
    });
  } catch (err: any) {
    running = false;
    console.error('[catalog-schedule] failed to start', err instanceof Error ? err.message : String(err));
    schedule(true);
  }
}

function startCatalogSchedule() {
  if (process.env.CATALOG_AUTO_UPDATE === '0') {
    console.log('[catalog-schedule] disabled');
    return;
  }
  schedule(false);
}

export {
  startCatalogSchedule,
};
