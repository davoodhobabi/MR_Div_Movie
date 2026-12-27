export type RunCapturedOptions = {
  timeoutMs?: number;
  maxStdout?: number;
  stdin?: 'ignore' | 'pipe';
};

export type RunCapturedResult = {
  status: number;
  stdout: Buffer;
  stderr: Buffer;
};
