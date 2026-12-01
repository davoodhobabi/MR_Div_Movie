import type { AuthTokens } from '../lib/auth/session.type';

export type AuthStatus = 'loading' | 'in' | 'out';

export type AuthContextValue = {
  status: AuthStatus;
  signIn: (tokens: AuthTokens) => Promise<void>;
  logout: () => Promise<void>;
  pendingPairCode: string | null;
  setPendingPairCode: (code: string) => void;
  clearPendingPairCode: () => void;
  approvePendingPair: () => Promise<boolean>;
};
