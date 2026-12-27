import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../env.logical.ts';

export function bunBin() {
  const configured = String(process.env.BUN_PATH || '').trim();
  if (configured && fs.existsSync(configured)) return configured;
  const vendor = path.join(PROJECT_ROOT, 'vendor', 'bun');
  if (fs.existsSync(vendor)) return vendor;
  return 'bun';
}
