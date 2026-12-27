import type { CSSProperties } from 'react';
import { colors } from './theme';

export const globalStyles = `
  * { box-sizing: border-box; }
  html, body, #root { margin: 0; min-height: 100%; }
  body {
    background: ${colors.background};
    color: ${colors.text};
    font-family: Tahoma, "Segoe UI", sans-serif;
  }
  button, input, textarea { font: inherit; }
`;

export const styles: Record<string, CSSProperties> = {
  page: {
    minHeight: '100vh',
    padding: 24,
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
    marginBottom: 24,
  },
  title: {
    margin: 0,
    fontSize: 24,
  },
  tabs: {
    display: 'flex',
    gap: 8,
  },
  tab: {
    border: `1px solid ${colors.border}`,
    background: colors.surface,
    color: colors.text,
    borderRadius: 12,
    padding: '10px 16px',
    cursor: 'pointer',
  },
  tabActive: {
    background: colors.accent,
    borderColor: colors.accent,
  },
  logout: {
    border: `1px solid ${colors.border}`,
    background: 'transparent',
    color: colors.textMuted,
    borderRadius: 12,
    padding: '10px 16px',
    cursor: 'pointer',
  },
  loading: {
    minHeight: '100vh',
    display: 'grid',
    placeItems: 'center',
    color: colors.textMuted,
  },
};
