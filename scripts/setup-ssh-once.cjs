#!/usr/bin/env node
/**
 * One-time local prep for remote-catalog.cjs (run on your Mac).
 * Does NOT configure cPanel — you still import the printed public key there.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EXAMPLE = path.join(ROOT, '.deploy-ssh.example.json');
const CONFIG = path.join(ROOT, '.deploy-ssh.json');
const key = path.join(os.homedir(), '.ssh', 'id_ed25519');
const pub = `${key}.pub`;

function run(cmd, args) {
  return spawnSync(cmd, args, { encoding: 'utf8' });
}

if (!fs.existsSync(CONFIG) && fs.existsSync(EXAMPLE)) {
  fs.copyFileSync(EXAMPLE, CONFIG);
  console.log('Created .deploy-ssh.json from example');
}

if (!fs.existsSync(pub)) {
  fs.mkdirSync(path.dirname(key), { recursive: true });
  const gen = run('ssh-keygen', [
    '-t',
    'ed25519',
    '-C',
    'dmovie-mac',
    '-f',
    key,
    '-N',
    '',
  ]);
  if (gen.status !== 0) {
    console.error(gen.stderr || gen.stdout);
    process.exit(1);
  }
  console.log('Generated', pub);
}

const pubkey = fs.readFileSync(pub, 'utf8').trim();
if (process.platform === 'darwin') {
  spawnSync('pbcopy', [], { input: pubkey });
  console.log('Public key copied to clipboard.');
}

console.log('\n--- Paste this in cPanel → SSH Access → Import Key → Authorize ---\n');
console.log(pubkey);
console.log('\n--- Then test: ssh movie-mrdiv "node -v" ---\n');
