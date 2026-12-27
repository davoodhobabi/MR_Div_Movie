export type PairCodeStatus = 'idle' | 'sending' | 'done' | 'error';

export type PairCodeEntryState = {
  code: string;
  status: PairCodeStatus;
  error: string;
  setCode: (value: string) => void;
  submit: () => void;
  scan: () => void;
};
