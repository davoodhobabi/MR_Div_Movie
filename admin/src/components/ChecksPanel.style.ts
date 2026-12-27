import type { CSSProperties } from 'react';
import { colors } from '../theme';

export const styles: Record<string, CSSProperties> = {
  wrap: {
    display: 'grid',
    gap: 16,
  },
  toolbar: {
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
  },
  button: {
    background: colors.accent,
    color: colors.text,
    border: 0,
    borderRadius: 12,
    padding: '10px 16px',
    cursor: 'pointer',
  },
  ghost: {
    background: colors.surface,
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 12,
    padding: '10px 16px',
    cursor: 'pointer',
  },
  card: {
    background: colors.surface,
    border: `1px solid ${colors.border}`,
    borderRadius: 18,
    padding: 16,
  },
  statusOk: {
    color: colors.ok,
    fontWeight: 700,
    margin: '0 0 12px',
  },
  statusFail: {
    color: colors.fail,
    fontWeight: 700,
    margin: '0 0 12px',
  },
  meta: {
    color: colors.textMuted,
    margin: '0 0 16px',
  },
  row: {
    display: 'grid',
    gridTemplateColumns: '90px 1fr 1.4fr',
    gap: 12,
    padding: '10px 0',
    borderTop: `1px solid ${colors.border}`,
  },
  history: {
    display: 'grid',
    gap: 8,
  },
  historyItem: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    color: colors.textMuted,
  },
  error: {
    color: colors.fail,
    margin: 0,
  },
};
