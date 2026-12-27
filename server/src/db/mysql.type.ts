export type SqlParam = string | number | bigint | boolean | Date | Buffer | Uint8Array | null;

export type RunResult = {
  changes: number;
  lastInsertRowid: number;
};

export type PreparedStatement = {
  get: (...params: unknown[]) => Promise<Record<string, unknown> | undefined>;
  all: (...params: unknown[]) => Promise<Record<string, unknown>[]>;
  run: (...params: unknown[]) => Promise<RunResult>;
};

export type MysqlConn = {
  exec: (sql: string) => Promise<void>;
  prepare: (sql: string) => PreparedStatement;
  get: (sql: string, ...params: unknown[]) => Promise<Record<string, unknown> | undefined>;
  all: (sql: string, ...params: unknown[]) => Promise<Record<string, unknown>[]>;
  run: (sql: string, ...params: unknown[]) => Promise<RunResult>;
  close: () => Promise<void>;
};
