const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const htmlPath = path.join(dist, 'index.html');

if (!fs.existsSync(htmlPath)) {
  throw new Error('dist/index.html missing');
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const html = fs.readFileSync(htmlPath, 'utf8');
const match = html.match(/entry-[a-f0-9]+\.js/);
const payload = {
  version: pkg.version,
  entry: match ? match[0] : '',
  builtAt: new Date().toISOString(),
};

fs.writeFileSync(path.join(dist, 'version.json'), `${JSON.stringify(payload)}\n`);
