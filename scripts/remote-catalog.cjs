/**
 * Run catalog jobs on the Iran host over SSH (no manual cPanel Terminal).
 *
 * One-time setup:
 *   cp .deploy-ssh.example.json .deploy-ssh.json
 *   ssh-copy-id -p 22 uiraukiw@movie.mr-div.ir
 *
 * Usage:
 *   node scripts/remote-catalog.cjs update
 *   node scripts/remote-catalog.cjs update -- --archive-only --skip-episodes
 *   node scripts/remote-catalog.cjs upload-db
 *   node scripts/remote-catalog.cjs restart
 *   node scripts/remote-catalog.cjs version
 *
 * Needs OpenSSH client (ssh, scp) on your Mac.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, '.deploy-ssh.json');
const LOCAL_DB = path.join(ROOT, 'private', 'catalog.sqlite');

function die(message, code = 1) {
  console.error(message);
  process.exit(code);
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    die('Missing .deploy-ssh.json (copy .deploy-ssh.example.json)');
  }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  if (!cfg.host || !cfg.user || !cfg.appDir) {
    die('.deploy-ssh.json needs host, user, appDir');
  }
  return {
    host: cfg.host,
    port: Number(cfg.port || 22),
    user: cfg.user,
    appDir: cfg.appDir.replace(/\/$/, ''),
    catalogDbPath:
      cfg.catalogDbPath ||
      path.join(path.dirname(cfg.appDir.replace(/\/$/, '')), 'private', 'catalog.sqlite'),
    node: cfg.node || 'node',
    restartAfterUpdate: cfg.restartAfterUpdate !== false,
  };
}

function sshBase(cfg) {
  return ['-p', String(cfg.port), '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=25'];
}

function sshTarget(cfg) {
  return `${cfg.user}@${cfg.host}`;
}

function runSsh(cfg, remoteCommand) {
  const args = [...sshBase(cfg), sshTarget(cfg), remoteCommand];
  const result = spawnSync('ssh', args, { stdio: 'inherit', encoding: 'utf8' });
  if (result.status !== 0) {
    die(`ssh failed (exit ${result.status ?? 1})`);
  }
}

function runScp(cfg, localPath, remotePath) {
  const args = [
    ...sshBase(cfg),
    localPath,
    `${sshTarget(cfg)}:${remotePath}`,
  ];
  const result = spawnSync('scp', args, { stdio: 'inherit', encoding: 'utf8' });
  if (result.status !== 0) {
    die(`scp failed (exit ${result.status ?? 1})`);
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function catalogEnv(cfg) {
  return `export CATALOG_DB_PATH=${shellQuote(cfg.catalogDbPath)}`;
}

function cmdUpdate(cfg, extraArgs) {
  const flags = extraArgs.length ? ` ${extraArgs.map(shellQuote).join(' ')}` : '';
  const remote = [
    `cd ${shellQuote(cfg.appDir)}`,
    catalogEnv(cfg),
    `${cfg.node} update-catalog.cjs${flags}`,
  ].join(' && ');
  console.log(`==> SSH update-catalog on ${cfg.host}`);
  runSsh(cfg, remote);
  if (cfg.restartAfterUpdate) cmdRestart(cfg);
}

function cmdRestart(cfg) {
  console.log(`==> SSH restart Node (restart.txt)`);
  runSsh(
    cfg,
    `cd ${shellQuote(cfg.appDir)} && date -u +%Y-%m-%dT%H:%M:%SZ > restart.txt && ls -la restart.txt`,
  );
}

function cmdUploadDb(cfg) {
  if (!fs.existsSync(LOCAL_DB)) {
    die(`Local DB not found: ${LOCAL_DB}\nRun: npm run catalog:update`);
  }
  const remoteDir = path.posix.dirname(cfg.catalogDbPath);
  console.log(`==> SCP ${LOCAL_DB} → ${cfg.host}:${cfg.catalogDbPath}`);
  runSsh(cfg, `mkdir -p ${shellQuote(remoteDir)}`);
  runScp(cfg, LOCAL_DB, cfg.catalogDbPath);
  if (cfg.restartAfterUpdate) cmdRestart(cfg);
}

function cmdVersion(cfg) {
  runSsh(
    cfg,
    `curl -sS -m 20 'https://movie.mr-div.ir/api/catalog/version' || curl -sS -m 20 'http://127.0.0.1:${process.env.PORT || 3000}/api/catalog/version'`,
  );
}

const argv = process.argv.slice(2);
const dash = argv.indexOf('--');
const sub = argv[0];
const extra = dash >= 0 ? argv.slice(dash + 1) : [];

if (!sub || sub === '-h' || sub === '--help') {
  console.log(`Usage:
  node scripts/remote-catalog.cjs update [-- archive flags]
  node scripts/remote-catalog.cjs upload-db
  node scripts/remote-catalog.cjs restart
  node scripts/remote-catalog.cjs version`);
  process.exit(0);
}

const cfg = loadConfig();

switch (sub) {
  case 'update':
    cmdUpdate(cfg, extra);
    break;
  case 'upload-db':
    cmdUploadDb(cfg);
    break;
  case 'restart':
    cmdRestart(cfg);
    break;
  case 'version':
    cmdVersion(cfg);
    break;
  default:
    die(`Unknown command: ${sub}`);
}
