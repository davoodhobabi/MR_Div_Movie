import fs from 'node:fs';
import path from 'node:path';
import { spawnInherit } from '../proc/proc.logical.ts';
import { catalogDataDir } from '../db/catalogDb.ts';
import { PROJECT_ROOT } from '../env.logical.ts';
import { bunBin } from '../runtime/bunBin.logical.ts';

function catalogLockPath() {
  return path.join(catalogDataDir(), 'catalog.lock');
}

export function stopRequestedCatalogUpdate() {
  const flag = path.join(PROJECT_ROOT, 'stop-catalog.flag');
  if (!fs.existsSync(flag)) return;
  try {
    fs.unlinkSync(flag);
  } catch {
    return;
  }
  let pid = 0;
  try {
    pid = Number(fs.readFileSync(catalogLockPath(), 'utf8'));
  } catch {
    pid = 0;
  }
  if (!pid) return;
  try {
    process.kill(pid, 'SIGKILL');
  } catch {}
}

export function startRequestedCatalogUpdate() {
  const flag = path.join(PROJECT_ROOT, 'run-catalog-once.flag');
  if (!fs.existsSync(flag)) return;
  try {
    fs.unlinkSync(flag);
  } catch {
    return;
  }
  spawnInherit(
    [bunBin(), path.join(PROJECT_ROOT, 'src', 'jobs', 'updateCatalog.ts')],
    PROJECT_ROOT,
  );
}
