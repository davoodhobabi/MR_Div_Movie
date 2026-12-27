import type { CSSProperties } from 'react';
import { colors } from '../theme';

export const styles: Record<string, CSSProperties> = {
  wrap: {
    display: 'grid',
    gridTemplateColumns: 'minmax(260px, 360px) 1fr',
    gap: 16,
  },
  card: {
    background: colors.surface,
    border: `1px solid ${colors.border}`,
    borderRadius: 18,
    padding: 16,
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  item: {
    width: '100%',
    textAlign: 'right',
    background: colors.surfaceElevated,
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    cursor: 'pointer',
  },
  unread: {
    borderColor: colors.accent,
  },
  meta: {
    color: colors.textMuted,
    fontSize: 13,
  },
  body: {
    whiteSpace: 'pre-wrap',
    lineHeight: 1.8,
  },
  error: {
    color: colors.fail,
  },
  empty: {
    color: colors.textMuted,
  },
};
