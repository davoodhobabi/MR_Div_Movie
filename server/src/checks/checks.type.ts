export type CheckResult = {
  name: string;
  ok: boolean;
  detail: string;
};

export type CheckRun = {
  id: number;
  ok: boolean;
  origin: string;
  results: CheckResult[];
  createdAt: number;
};
