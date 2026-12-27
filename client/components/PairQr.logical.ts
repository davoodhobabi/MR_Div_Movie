import QRCore from 'qrcode/lib/core/qrcode';
import type { QrCells } from './PairQr.type';

export function qrCells(value: string): QrCells | null {
  if (!value) return null;
  const code = QRCore.create(value, { errorCorrectionLevel: 'M' });
  const size = code.modules.size;
  const rows: boolean[][] = [];
  for (let y = 0; y < size; y += 1) {
    const row: boolean[] = [];
    for (let x = 0; x < size; x += 1) row.push(Boolean(code.modules.get(y, x)));
    rows.push(row);
  }
  return { size, rows };
}
