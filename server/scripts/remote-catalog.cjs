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

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function cmdUpdate(cfg, extraArgs) {
  const flags = extraArgs.length ? ` ${extraArgs.map(shellQuote).join(' ')}` : '';
  const remote = [
    `cd ${shellQuote(cfg.appDir)}`,
    `./vendor/bun src/jobs/updateCatalog.ts${flags}`,
  ].join(' && ');
  console.log(`==> SSH update-catalog on ${cfg.host}`);
  runSsh(cfg, remote);
  if (cfg.restartAfterUpdate) cmdRestart(cfg);
}

function cmdRestart(cfg) {
  console.log(`==> SSH restart app (restart.txt)`);
  runSsh(
    cfg,
    `cd ${shellQuote(cfg.appDir)} && date -u +%Y-%m-%dT%H:%M:%SZ > tmp/restart.txt`,
  );
}

function cmdNpmInstall(cfg) {
  const remote = [
    `cd ${shellQuote(cfg.appDir)}`,
    'chmod 755 vendor/bun vendor/ffmpeg || true',
    'date -u +%Y-%m-%dT%H:%M:%SZ > tmp/restart.txt',
  ].join(' && ');
  console.log(`==> SSH npm install --omit=dev on ${cfg.host}`);
  runSsh(cfg, remote);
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
  node scripts/remote-catalog.cjs restart
  node scripts/remote-catalog.cjs npm-install
  node scripts/remote-catalog.cjs version`);
  process.exit(0);
}

const cfg = loadConfig();

switch (sub) {
  case 'update':
    cmdUpdate(cfg, extra);
    break;
  case 'restart':
    cmdRestart(cfg);
    break;
  case 'npm-install':
    cmdNpmInstall(cfg);
    break;
  case 'version':
    cmdVersion(cfg);
    break;
  default:
    die(`Unknown command: ${sub}`);
}
