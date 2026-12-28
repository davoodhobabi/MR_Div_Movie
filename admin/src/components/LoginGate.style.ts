import type { CSSProperties } from 'react';
import { colors } from '../theme';

export const styles: Record<string, CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'grid',
    placeItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    background: colors.surface,
    border: `1px solid ${colors.border}`,
    borderRadius: 18,
    padding: 24,
    display: 'grid',
    gap: 12,
  },
  title: {
    margin: 0,
    fontSize: 22,
  },
  hint: {
    margin: 0,
    color: colors.textMuted,
    lineHeight: 1.7,
  },
  passwordWrap: {
    position: 'relative',
  },
  usernameInput: {
    width: '100%',
    background: colors.surfaceElevated,
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 12,
    padding: '12px 14px',
    boxSizing: 'border-box',
  },
  input: {
    width: '100%',
    background: colors.surfaceElevated,
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 12,
    padding: '12px 44px 12px 14px',
    boxSizing: 'border-box',
  },
  passwordToggle: {
    position: 'absolute',
    top: '50%',
    right: 8,
    transform: 'translateY(-50%)',
    width: 32,
    height: 32,
    display: 'grid',
    placeItems: 'center',
    border: 0,
    background: 'transparent',
    color: colors.textMuted,
    cursor: 'pointer',
    padding: 0,
  },
  button: {
    background: colors.accent,
    color: colors.text,
    border: 0,
    borderRadius: 12,
    padding: '12px 14px',
    cursor: 'pointer',
  },
  error: {
    margin: 0,
    color: colors.fail,
  },
};
