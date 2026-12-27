export type SqlParam = string | number | bigint | boolean | Date | Buffer | Uint8Array | null;

export type RunResult = {
  changes: number;
  lastInsertRowid: number;
};

export type PreparedStatement = {
  get: (...params: SqlParam[]) => Promise<Record<string, unknown> | undefined>;
  all: (...params: SqlParam[]) => Promise<Record<string, unknown>[]>;
  run: (...params: SqlParam[]) => Promise<RunResult>;
};

export type MysqlConn = {
  exec: (sql: string) => Promise<void>;
  prepare: (sql: string) => PreparedStatement;
  get: (sql: string, ...params: SqlParam[]) => Promise<Record<string, unknown> | undefined>;
  all: (sql: string, ...params: SqlParam[]) => Promise<Record<string, unknown>[]>;
  run: (sql: string, ...params: SqlParam[]) => Promise<RunResult>;
  close: () => Promise<void>;
};
