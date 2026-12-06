const { parentPort } = require('node:worker_threads');
const mysql = require('mysql2/promise');
const { isPragma, pragmaTable, splitSql, translateStatement } = require('./sqlDialect.cjs');

let connection;

async function getConnection() {
  if (connection) return connection;
  const config = require('node:worker_threads').workerData;
  connection = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    charset: 'utf8mb4',
    connectTimeout: 15000,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: false,
  });
  await connection.query("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
  return connection;
}

function normalize(value) {
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return value;
}

function normalizeRow(row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) out[key] = normalize(value);
  return out;
}

function wrapError(err) {
  const message = err instanceof Error ? err.message : String(err);
  const code = err && err.code;
  const duplicate = code === 'ER_DUP_ENTRY' || (err && err.errno) === 1062;
  return {
    message: duplicate && !message.includes('UNIQUE') ? `${message} UNIQUE` : message,
    code: code || '',
    errno: err && err.errno ? err.errno : 0,
  };
}

function isDuplicateIndex(err) {
  return (err && err.code) === 'ER_DUP_KEYNAME' || (err && err.errno) === 1061;
}

async function query(sql, params) {
  const bound = (params || []).map((value) => (value === undefined ? null : value));
  try {
    return await (await getConnection()).query(sql, bound);
  } catch (err) {
    const lost =
      err &&
      (err.code === 'PROTOCOL_CONNECTION_LOST' ||
        err.code === 'ECONNRESET' ||
        err.code === 'EPIPE');
    if (!lost) throw err;
    try {
      if (connection) await connection.end();
    } catch {
      /* already closed */
    }
    connection = null;
    return (await getConnection()).query(sql, bound);
  }
}

async function runStatement(statement) {
  if (isPragma(statement)) return;
  const sql = translateStatement(statement);
  try {
    await query(sql);
  } catch (err) {
    if (isDuplicateIndex(err) && /^CREATE\s+(UNIQUE\s+)?INDEX\b/i.test(sql)) return;
    throw err;
  }
}

async function handle(op) {
  if (op.type === 'exec') {
    for (const statement of splitSql(op.sql)) await runStatement(statement);
    return null;
  }
  const info = pragmaTable(op.sql);
  let sql = op.sql;
  let params = op.params || [];
  if (info) {
    sql = `SELECT COLUMN_NAME AS name,
                  CASE WHEN IS_NULLABLE = 'NO' THEN 1 ELSE 0 END AS \`notnull\`
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
           ORDER BY ORDINAL_POSITION`;
    params = [info];
  } else {
    sql = translateStatement(sql);
  }
  const [rows] = await query(sql, params);
  if (op.type === 'get') {
    if (!Array.isArray(rows) || !rows[0]) return null;
    return normalizeRow(rows[0]);
  }
  if (op.type === 'all') {
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => normalizeRow(row));
  }
  return {
    changes: Number(rows && rows.affectedRows ? rows.affectedRows : 0),
    lastInsertRowid: Number(rows && rows.insertId ? rows.insertId : 0),
  };
}

parentPort.on('message', async ({ op, port, sharedBuffer }) => {
  const flag = new Int32Array(sharedBuffer);
  try {
    const result = await handle(op);
    port.postMessage({ result });
  } catch (err) {
    port.postMessage({ error: wrapError(err) });
  } finally {
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
  }
});
