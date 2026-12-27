import type { CSSProperties } from 'react';
import { colors } from '../theme';

export const styles: Record<string, CSSProperties> = {
  card: {
    maxWidth: 640,
    background: colors.surface,
    border: `1px solid ${colors.border}`,
    borderRadius: 18,
    padding: 20,
    display: 'grid',
    gap: 12,
  },
  title: {
    margin: 0,
    fontSize: 20,
  },
  hint: {
    margin: 0,
    color: colors.textMuted,
    lineHeight: 1.7,
  },
  label: {
    color: colors.textMuted,
    fontSize: 13,
  },
  input: {
    width: '100%',
    background: colors.surfaceElevated,
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 12,
    padding: '12px 14px',
  },
  area: {
    width: '100%',
    minHeight: 120,
    resize: 'vertical',
    background: colors.surfaceElevated,
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 12,
    padding: '12px 14px',
  },
  button: {
    background: colors.accent,
    color: colors.text,
    border: 0,
    borderRadius: 12,
    padding: '12px 16px',
    cursor: 'pointer',
  },
  buttonDisabled: {
    opacity: 0.55,
    cursor: 'default',
  },
  meta: {
    color: colors.textMuted,
  },
  ok: {
    color: colors.ok,
  },
  error: {
    color: colors.fail,
    margin: 0,
  },
};
