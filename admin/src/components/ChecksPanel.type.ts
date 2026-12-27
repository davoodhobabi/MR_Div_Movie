import type { CheckRun } from '../lib/api.type';

export type ChecksPanelState = {
  latest: CheckRun | null;
  items: CheckRun[];
  busy: boolean;
  error: string;
  loading: boolean;
  refresh: () => void;
  runNow: () => void;
};
