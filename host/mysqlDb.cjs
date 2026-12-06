const path = require('node:path');
const { MessageChannel, Worker, receiveMessageOnPort } = require('node:worker_threads');

const QUERY_TIMEOUT_MS = 120000;

let worker = null;
let shared = null;
let lastError = null;

function mysqlConfig() {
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
  return { host, port, user, password, database };
}

function ensureWorker() {
  if (worker) return;
  lastError = null;
  shared = new Int32Array(new SharedArrayBuffer(4));
  worker = new Worker(path.join(__dirname, 'mysqlWorker.cjs'), {
    workerData: mysqlConfig(),
  });
  worker.unref();
  worker.on('error', (err) => {
    lastError = err instanceof Error ? err : new Error(String(err));
    Atomics.store(shared, 0, 1);
    Atomics.notify(shared, 0);
  });
}

function call(op) {
  ensureWorker();
  if (lastError) {
    const err = lastError;
    lastError = null;
    worker = null;
    throw err;
  }
  const { port1, port2 } = new MessageChannel();
  Atomics.store(shared, 0, 0);
  worker.postMessage({ op, port: port2, sharedBuffer: shared.buffer }, [port2]);
  const status = Atomics.wait(shared, 0, 0, QUERY_TIMEOUT_MS);
  const received = receiveMessageOnPort(port1);
  port1.close();
  if (lastError) {
    const err = lastError;
    lastError = null;
    worker = null;
    throw err;
  }
  if (status === 'timed-out' || !received) {
    throw new Error('MySQL timed out');
  }
  const message = received.message;
  if (message.error) {
    const err = new Error(message.error.message);
    err.code = message.error.code;
    err.errno = message.error.errno;
    throw err;
  }
  return message.result;
}

function openMysql() {
  return {
    exec(sql) {
      call({ type: 'exec', sql: String(sql || '') });
    },
    prepare(sql) {
      const text = String(sql || '');
      return {
        get(...params) {
          const row = call({ type: 'get', sql: text, params });
          return row == null ? undefined : row;
        },
        all(...params) {
          const rows = call({ type: 'all', sql: text, params });
          return Array.isArray(rows) ? rows : [];
        },
        run(...params) {
          const result = call({ type: 'run', sql: text, params });
          return {
            changes: Number(result && result.changes ? result.changes : 0),
            lastInsertRowid: Number(result && result.lastInsertRowid ? result.lastInsertRowid : 0),
          };
        },
      };
    },
    close() {},
  };
}

module.exports = { mysqlConfig, openMysql };
