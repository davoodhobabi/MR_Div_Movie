'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const SOCK = path.join(ROOT, 'tmp', 'dmovie-bun.sock');
const BUN = path.join(ROOT, 'vendor', 'bun');

function bunPath() {
  if (process.env.BUN_PATH && fs.existsSync(process.env.BUN_PATH)) return process.env.BUN_PATH;
  if (fs.existsSync(BUN)) return BUN;
  return 'bun';
}

function waitForSocket(timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (fs.existsSync(SOCK)) {
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('BUN_SOCKET_TIMEOUT'));
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

fs.mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
try {
  fs.unlinkSync(SOCK);
} catch {}

const child = spawn(bunPath(), [path.join(ROOT, 'src', 'index.ts')], {
  cwd: ROOT,
  env: {
    ...process.env,
    BUN_PATH: bunPath(),
    DMOVIE_LISTEN_UNIX: SOCK,
    DMOVIE_DIST: path.join(ROOT, 'dist'),
    DMOVIE_ADMIN_DIST: path.join(ROOT, 'admin'),
  },
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  console.error('[dmovie-passenger] bun exited', code, signal || '');
  process.exit(code || 1);
});

process.on('SIGTERM', () => child.kill('SIGTERM'));
process.on('SIGINT', () => child.kill('SIGINT'));

waitForSocket(20000)
  .then(() => {
    const server = http.createServer((req, res) => {
      const proxy = http.request(
        {
          socketPath: SOCK,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (pres) => {
          res.writeHead(pres.statusCode || 502, pres.headers);
          pres.pipe(res);
        },
      );
      proxy.on('error', (err) => {
        if (!res.headersSent) {
          res.statusCode = 502;
          res.end('BAD_GATEWAY');
        }
        console.error('[dmovie-passenger] proxy', err.message);
      });
      req.pipe(proxy);
    });
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[dmovie-passenger] listening ${PORT} -> ${SOCK}`);
    });
  })
  .catch((err) => {
    console.error('[dmovie-passenger] start failed', err instanceof Error ? err.message : String(err));
    child.kill('SIGKILL');
    process.exit(1);
  });
