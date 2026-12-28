import fs from 'node:fs';
import path from 'node:path';

export const PROJECT_ROOT = path.resolve(import.meta.dir, '..');
export const SIBLING_APP_ROOT = path.resolve(PROJECT_ROOT, '..', 'client');

function applyEnvFile(file: string, override: boolean) {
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
    if (override || !process.env[key]) process.env[key] = value;
  }
}

export function loadEnv() {
  applyEnvFile(path.join(PROJECT_ROOT, '.env'), true);
  applyEnvFile(path.join(SIBLING_APP_ROOT, '.env'), false);
}

export function catalogDataDir() {
  const configured = process.env.CATALOG_DB_PATH;
  if (configured) {
    const resolved = path.resolve(configured);
    return resolved.endsWith('.sqlite') ? path.dirname(resolved) : resolved;
  }
  const localPrivate = path.join(PROJECT_ROOT, 'private');
  if (fs.existsSync(localPrivate)) return localPrivate;
  const parentPrivate = path.join(PROJECT_ROOT, '..', 'private');
  if (fs.existsSync(parentPrivate)) return parentPrivate;
  return path.join(SIBLING_APP_ROOT, 'private');
}
