const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor');
const DEST = path.join(VENDOR, 'bun');
const ZIP = path.join(VENDOR, 'bun-linux-x64.zip');
const URL =
  process.env.BUN_LINUX_URL ||
  'https://github.com/oven-sh/bun/releases/latest/download/bun-linux-x64.zip';

function download(url, outPath) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(outPath);
    const get = (href, redirects = 0) => {
      https
        .get(href, (res) => {
          if (
            res.statusCode &&
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location &&
            redirects < 5
          ) {
            res.resume();
            get(res.headers.location, redirects + 1);
            return;
          }
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP_${res.statusCode}`));
            res.resume();
            return;
          }
          res.pipe(file);
          file.on('finish', () => file.close(() => resolve()));
        })
        .on('error', reject);
    };
    get(url);
  });
}

async function main() {
  fs.mkdirSync(VENDOR, { recursive: true });
  if (fs.existsSync(DEST) && fs.statSync(DEST).size > 1_000_000) {
    console.log('bun already present:', DEST);
    return;
  }
  console.log('Downloading linux-x64 bun...');
  await download(URL, ZIP);
  execFileSync('unzip', ['-o', ZIP, '-d', VENDOR], { stdio: 'inherit' });
  const extracted = path.join(VENDOR, 'bun-linux-x64', 'bun');
  if (!fs.existsSync(extracted)) {
    throw new Error('bun binary missing after unzip');
  }
  fs.copyFileSync(extracted, DEST);
  fs.chmodSync(DEST, 0o755);
  fs.rmSync(path.join(VENDOR, 'bun-linux-x64'), { recursive: true, force: true });
  fs.rmSync(ZIP, { force: true });
  console.log('saved', DEST, fs.statSync(DEST).size);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
