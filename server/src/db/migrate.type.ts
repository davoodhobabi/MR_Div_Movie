export type TableStatus = {
  name: string;
  rows: number;
};

export type MigrateStatus = {
  ok: boolean;
  database: string;
  tables: TableStatus[];
  missing: string[];
};
