import { SQL, type ReservedSQL } from 'bun';
import type { MysqlConn, PreparedStatement, RunResult, SqlParam } from './mysql.type';

let client: SQL | null = null;
let reserved: ReservedSQL | null = null;
let txChain: Promise<void> = Promise.resolve();
let releaseTx: (() => void) | null = null;

function mysqlUrl() {
  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  const password = process.env.MYSQL_PASSWORD;
  if (!host || !user || !database || password == null) {
    throw new Error(
      'MySQL env is incomplete. Set MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE',
    );
  }
  const port = Number(process.env.MYSQL_PORT || 3306);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error('MYSQL_PORT must be a positive integer');
  }
  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

export function getSql() {
  if (!client) {
    client = new SQL({
      adapter: 'mysql',
      url: mysqlUrl(),
      max: 8,
      idleTimeout: 30,
      connectionTimeout: 15,
    });
  }
  return client;
}

function splitSql(sql: string) {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (quote) {
      current += ch;
      if (ch === quote && sql[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function rewriteSql(sql: string) {
  let text = String(sql || '').trim();
  text = text.replace(/\bBEGIN\s+IMMEDIATE\b/gi, 'START TRANSACTION');
  text = text.replace(/\bBEGIN\s+TRANSACTION\b/gi, 'START TRANSACTION');
  text = text.replace(/^\s*BEGIN\s*$/i, 'START TRANSACTION');
  text = text.replace(/\bINSERT\s+OR\s+IGNORE\b/gi, 'INSERT IGNORE');
  text = text.replace(/\bINSERT\s+OR\s+REPLACE\b/gi, 'REPLACE');
  text = text.replace(/\bCREATE\s+(UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\b/gi, 'CREATE $1INDEX');
  text = text.replace(/\bON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET\b/gi, 'ON DUPLICATE KEY UPDATE');
  text = text.replace(/\bexcluded\.([A-Za-z_][A-Za-z0-9_]*)/g, 'VALUES($1)');
  if (/^CREATE\s+(TEMPORARY\s+)?TABLE\b/i.test(text) && !/\bENGINE\s*=/i.test(text)) {
    text += ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  }
  return text;
}

function pragmaTable(sql: string) {
  const match = /^\s*PRAGMA\s+table_info\s*\(\s*([A-Za-z0-9_]+)\s*\)\s*$/i.exec(String(sql || ''));
  return match ? match[1] : null;
}

function activeSql() {
  return reserved || getSql();
}

function isBegin(sql: string) {
  return /^(START\s+TRANSACTION|BEGIN)\b/i.test(sql.trim());
}

function isEnd(sql: string) {
  return /^(COMMIT|ROLLBACK)\b/i.test(sql.trim());
}

async function beginTx() {
  const previous = txChain;
  let unlock: () => void = () => {};
  txChain = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  await previous;
  releaseTx = unlock;
  reserved = await getSql().reserve();
}

async function endTx() {
  const current = reserved;
  reserved = null;
  if (current) await current.release();
  const unlock = releaseTx;
  releaseTx = null;
  if (unlock) unlock();
}

function asSqlParams(params: unknown[]): SqlParam[] {
  return params.map((value) => {
    if (value == null) return null;
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'bigint' ||
      typeof value === 'boolean' ||
      value instanceof Date ||
      Buffer.isBuffer(value) ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    return String(value);
  });
}

async function runUnsafe(sql: string, params: unknown[] = []) {
  const rewritten = rewriteSql(sql);
  const table = pragmaTable(sql);
  if (table) {
    const rows = await activeSql().unsafe(
      `SELECT COLUMN_NAME AS name, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table],
    );
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      name: row.name,
      notnull: String(row.nullable).toUpperCase() === 'NO' ? 1 : 0,
    }));
  }
  if (/^\s*PRAGMA\b/i.test(sql)) return [];
  if (isBegin(rewritten)) {
    await beginTx();
    try {
      return await reserved!.unsafe(rewritten, asSqlParams(params));
    } catch (err) {
      await endTx();
      throw err;
    }
  }
  try {
    return await activeSql().unsafe(rewritten, asSqlParams(params));
  } finally {
    if (isEnd(rewritten)) await endTx();
  }
}

function asRows(result: unknown): Record<string, unknown>[] {
  if (!result) return [];
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  return [];
}

function asRun(result: unknown): RunResult {
  const header = result as
    | { affectedRows?: number; insertId?: number; lastInsertRowid?: number; count?: number }
    | undefined;
  return {
    changes: Number(header?.affectedRows ?? header?.count ?? 0),
    lastInsertRowid: Number(header?.insertId ?? header?.lastInsertRowid ?? 0),
  };
}

export function openMysql(): MysqlConn {
  return {
    async exec(sql: string) {
      for (const part of splitSql(sql)) {
        try {
          await runUnsafe(part);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (/Duplicate key name|already exists/i.test(message)) continue;
          throw err;
        }
      }
    },
    prepare(sql: string): PreparedStatement {
      const text = String(sql || '');
      return {
        async get(...params: unknown[]) {
          const rows = asRows(await runUnsafe(text, params));
          return rows[0];
        },
        async all(...params: unknown[]) {
          return asRows(await runUnsafe(text, params));
        },
        async run(...params: unknown[]) {
          return asRun(await runUnsafe(text, params));
        },
      };
    },
    async get(sql: string, ...params: unknown[]) {
      const rows = asRows(await runUnsafe(String(sql || ''), params));
      return rows[0];
    },
    async all(sql: string, ...params: unknown[]) {
      return asRows(await runUnsafe(String(sql || ''), params));
    },
    async run(sql: string, ...params: unknown[]) {
      return asRun(await runUnsafe(String(sql || ''), params));
    },
    async close() {},
  };
}

export async function closeMysql() {
  if (!client) return;
  await client.close();
  client = null;
}

export async function mysqlPing() {
  try {
    const row = await openMysql().prepare('SELECT 1 AS n').get();
    return { ok: !!(row && Number(row.n) === 1) };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
