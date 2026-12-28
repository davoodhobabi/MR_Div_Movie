const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLIENT_ROOT = path.join(ROOT, '..', 'client');
const ADMIN_ROOT = path.join(ROOT, '..', 'admin');
const CONFIG_PATH = path.join(ROOT, '.deploy-ftp.json');
const CLARITY_ID = 'ypeknhok6c';
const SITE_ORIGIN = 'https://movie.mr-div.ir';

const args = new Set(process.argv.slice(2));
const skipExport = args.has('--skip-export');
const skipApks = args.has('--skip-apks');
const skipFfmpeg = args.has('--skip-ffmpeg');
const skipBun = args.has('--skip-bun');
const skipVerify = args.has('--skip-verify');
const dryRun = args.has('--dry-run');

const OLD_REMOTE_FILES = [
  'adminApi.cjs',
  'authDb.cjs',
  'authTokens.cjs',
  'catalogApi.cjs',
  'catalogDb.cjs',
  'catalogFetch.cjs',
  'catalogMediaHosts.cjs',
  'catalogSchedule.cjs',
  'crawlEpisodes.cjs',
  'episodeListing.cjs',
  'fill-fresh.cjs',
  'folderListingProxy.cjs',
  'imdbPoster.cjs',
  'mediaCredits.cjs',
  'mediaHls.cjs',
  'mediaStream.cjs',
  'mkvSubtitles.js',
  'mysqlDb.cjs',
  'mysqlWorker.cjs',
  'package-lock.json',
  'parseArchive.cjs',
  'persianEnrich.cjs',
  'personApi.cjs',
  'posterUrls.cjs',
  'profileImage.cjs',
  'pushApi.cjs',
  'pushStore.cjs',
  'sqlDialect.cjs',
  'supportApi.cjs',
  'tmdbImage.cjs',
  'update-catalog.cjs',
  'v2Api.cjs',
];

function die(message, code = 1) {
  console.error(message);
  process.exit(code);
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    die('Missing .deploy-ftp.json (copy .deploy-ftp.example.json)');
  }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  if (!cfg.host || !cfg.user || !cfg.password) {
    die('FTP host/user/password required in .deploy-ftp.json');
  }
  return {
    host: cfg.host,
    port: Number(cfg.port || 21),
    user: cfg.user,
    password: String(cfg.password),
    remoteDir: cfg.remoteDir || '/',
  };
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: 'inherit',
    ...options,
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

function releaseRank(name) {
  const code = name.match(/-vc(\d+)/);
  if (code) return Number(code[1]);
  const version = name.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!version) return 0;
  return Number(version[1]) * 10000 + Number(version[2]) * 100 + Number(version[3]);
}

function latestMatching(dir, re) {
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((name) => re.test(name))
    .map((name) => {
      const full = path.join(dir, name);
      return {
        full,
        rank: releaseRank(name),
        mtime: fs.statSync(full).mtimeMs,
        size: fs.statSync(full).size,
      };
    })
    .filter((item) => item.size > 1_000_000)
    .sort((a, b) => b.rank - a.rank || b.mtime - a.mtime);
  return files[0]?.full || null;
}

function ensureSiteApks() {
  const publicDownloads = path.join(CLIENT_ROOT, 'public', 'downloads');
  fs.mkdirSync(publicDownloads, { recursive: true });
  const built =
    fs.existsSync(path.join(CLIENT_ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'))
      ? path.join(CLIENT_ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
      : null;
  const phone =
    latestMatching(path.join(CLIENT_ROOT, 'releases', 'android'), /MrDiv_Movie-.*-phone\.apk$/) ||
    latestMatching(path.join(CLIENT_ROOT, 'releases', 'android'), /MrDiv_Movie-.*\.apk$/) ||
    built;
  const tv =
    latestMatching(path.join(CLIENT_ROOT, 'releases', 'tv'), /MrDiv_Movie-.*-tv\.apk$/) ||
    latestMatching(path.join(CLIENT_ROOT, 'releases', 'tv'), /MrDiv_Movie-.*-android-tv\.apk$/) ||
    phone;
  const mapping = [
    ['android.apk', phone || tv],
    ['android-tv.apk', tv],
  ];
  for (const [name, source] of mapping) {
    if (!source) {
      die(`Missing ${name}. Build first (./scripts/release-apk.sh) or pass --skip-apks.`);
    }
    fs.copyFileSync(source, path.join(publicDownloads, name));
    console.log('apk', name, '←', path.relative(ROOT, source));
  }
}

function writeProductionPackage() {
  const dest = path.join(ROOT, 'tmp', 'package.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(
    dest,
    `${JSON.stringify(
      {
        name: 'dmovie-api',
        private: true,
        main: 'server.js',
        scripts: { start: 'bun src/index.ts' },
      },
      null,
      2,
    )}\n`,
  );
  return dest;
}

function readBundleMeta() {
  const htmlPath = path.join(CLIENT_ROOT, 'dist', 'index.html');
  if (!fs.existsSync(htmlPath)) {
    die('dist/index.html missing — export failed or --skip-export without dist/');
  }
  const html = fs.readFileSync(htmlPath);
  if (!html.includes(CLARITY_ID)) {
    die(`dist/index.html missing Clarity id ${CLARITY_ID}`);
  }
  const match = html.toString('utf8').match(/entry-[a-f0-9]+\.js/);
  if (!match) {
    die('dist/index.html has no entry-*.js script');
  }
  const name = match[0];
  const bundlePath = path.join(CLIENT_ROOT, 'dist', '_expo', 'static', 'js', 'web', name);
  if (!fs.existsSync(bundlePath)) {
    die(`Missing web bundle: ${bundlePath}`);
  }
  return {
    htmlPath,
    name,
    bundlePath,
    size: fs.statSync(bundlePath).size,
  };
}

function walkFiles(dir, onFile) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, onFile);
      continue;
    }
    if (entry.name === '.DS_Store') continue;
    onFile(full);
  }
}

function collectUploadFiles(entryName, packagePath) {
  const files = [];
  const seen = new Set();
  const add = (local, remote) => {
    if (!fs.existsSync(local) || !fs.statSync(local).isFile()) return;
    if (seen.has(remote)) return;
    seen.add(remote);
    files.push({
      local,
      remote,
      size: fs.statSync(local).size,
    });
  };

  walkFiles(path.join(CLIENT_ROOT, 'dist'), (full) => {
    const rel = path.relative(path.join(CLIENT_ROOT, 'dist'), full).split(path.sep).join('/');
    if (rel === 'index.html' || rel.endsWith(`/${entryName}`) || path.basename(full) === entryName) return;
    if (skipApks && full.endsWith('.apk')) return;
    add(full, `dist/${rel}`);
  });

  walkFiles(path.join(ROOT, 'src'), (full) => {
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    add(full, rel);
  });

  walkFiles(path.join(ADMIN_ROOT, 'dist'), (full) => {
    const rel = path.relative(path.join(ADMIN_ROOT, 'dist'), full).split(path.sep).join('/');
    add(full, `admin/${rel}`);
  });

  add(path.join(ROOT, 'passenger.cjs'), 'server.js');
  add(packagePath, 'package.json');
  add(path.join(ROOT, 'tsconfig.json'), 'tsconfig.json');

  const ffmpeg = path.join(ROOT, 'vendor', 'ffmpeg');
  if (!skipFfmpeg && fs.existsSync(ffmpeg)) add(ffmpeg, 'vendor/ffmpeg');
  const bun = path.join(ROOT, 'vendor', 'bun');
  if (!skipBun && fs.existsSync(bun)) add(bun, 'vendor/bun');

  return files.sort((a, b) => a.size - b.size);
}

const py = `
import json, sys, time
from io import BytesIO
from pathlib import Path
from ftplib import FTP

cfg = json.loads(sys.argv[1])
meta = json.loads(sys.argv[2])
root = "/" + str(cfg["remoteDir"]).strip("/")
name = meta["name"]
bundle = Path(meta["bundlePath"])
total = int(meta["size"])
html = Path(meta["htmlPath"]).read_bytes()
files = meta.get("files") or []
old_files = meta.get("oldFiles") or []

def connect():
    ftp = FTP()
    ftp.connect(cfg["host"], int(cfg["port"]), timeout=180)
    ftp.login(cfg["user"], cfg["password"])
    ftp.set_pasv(True)
    welcome = (ftp.getwelcome() or "").splitlines()[0]
    print("welcome", welcome, flush=True)
    return ftp

def ensure_cwd(ftp, relative=""):
    ftp.cwd(root)
    for part in [p for p in relative.strip("/").split("/") if p]:
        try:
            ftp.cwd(part)
        except Exception:
            ftp.mkd(part)
            ftp.cwd(part)

def progress(label, size):
    sent = {"n": 0, "t": time.time()}
    def tick(block):
        sent["n"] += len(block)
        now = time.time()
        if size >= 1024 * 1024 and (now - sent["t"] >= 2 or sent["n"] >= size):
            pct = 100.0 * sent["n"] / size if size else 0
            print(f"{label} {sent['n']}/{size} ({pct:.1f}%)", flush=True)
            sent["t"] = now
    return tick

def put_file(ftp, local_path, remote_rel, size):
    parent, _, filename = remote_rel.rpartition("/")
    ensure_cwd(ftp, parent)
    try:
        current = ftp.size(filename)
    except Exception:
        current = None
    always_put = filename in {
        "server.js",
        "package.json",
        "sw.js",
        "manifest.json",
        "version.json",
        "index.html",
        "bun",
        "ffmpeg",
    } or remote_rel.startswith("src/")
    if current == size and not always_put:
        print("skip", remote_rel, size, flush=True)
        return ftp
    if current is not None and current != size:
        try:
            ftp.delete(filename)
            print("deleted partial", remote_rel, current, flush=True)
        except Exception:
            pass
    with local_path.open("rb") as fh:
        ftp.storbinary(
            f"STOR {filename}",
            fh,
            blocksize=256 * 1024,
            callback=progress(remote_rel, size),
        )
    remote = ftp.size(filename)
    print("put", remote_rel, remote, flush=True)
    if remote != size:
        raise RuntimeError(f"size mismatch {remote_rel}: remote={remote} local={size}")
    if filename in {"bun", "ffmpeg"}:
        try:
            ftp.sendcmd(f"SITE CHMOD 755 {filename}")
            print("chmod", remote_rel, flush=True)
        except Exception as err:
            print("chmod-fail", remote_rel, err, flush=True)
    return ftp

last = None
for attempt in range(1, 8):
    try:
        print(f"attempt {attempt}", flush=True)
        ftp = connect()

        ensure_cwd(ftp, "dist/_expo/static/js/web")
        for item in list(ftp.nlst()):
            if item in (".", ".."):
                continue
            if item.startswith("entry-") and item.endswith(".js") and item != name:
                ftp.delete(item)
                print("deleted", item, flush=True)

        try:
            existing = ftp.size(name)
        except Exception:
            existing = None
        if existing is not None and existing != total:
            ftp.delete(name)
            print("deleted partial", existing, flush=True)
            existing = None
        if existing == total:
            print("bundle already complete", existing, flush=True)
        else:
            with bundle.open("rb") as fh:
                ftp.storbinary(
                    f"STOR {name}",
                    fh,
                    blocksize=256 * 1024,
                    callback=progress("bundle", total),
                )
            remote = ftp.size(name)
            print("remote bundle", remote, remote == total, flush=True)
            if remote != total:
                raise RuntimeError("bundle size mismatch")

        ensure_cwd(ftp, "dist")
        ftp.storbinary("STOR index.html", BytesIO(html))
        print("index", ftp.size("index.html"), flush=True)

        for item in files:
            local_path = Path(item["local"])
            remote_rel = item["remote"]
            size = int(item["size"])
            if size > 2 * 1024 * 1024:
                try:
                    ftp.quit()
                except Exception:
                    try:
                        ftp.close()
                    except Exception:
                        pass
                ftp = connect()
            ftp = put_file(ftp, local_path, remote_rel, size)

        ensure_cwd(ftp, "")
        for old in old_files:
            try:
                ftp.delete(old)
                print("deleted-old", old, flush=True)
            except Exception:
                pass

        ensure_cwd(ftp, "tmp")
        stamp = str(int(time.time())).encode()
        ftp.storbinary("STOR restart.txt", BytesIO(stamp))
        print("restart touched", flush=True)

        ftp.quit()
        print("ftp done", flush=True)
        break
    except Exception as err:
        last = err
        print("fail", type(err).__name__, err, flush=True)
        time.sleep(min(30, 2 * attempt))
else:
    raise SystemExit(f"all FTP attempts failed: {last}")
`;

function ftpUpload(cfg, meta, files) {
  console.log(
    `==> FTP ${cfg.user}@${cfg.host}:${cfg.port}${cfg.remoteDir} → ${meta.name} (${meta.size} bytes), ${files.length} extras`,
  );
  const result = spawnSync(
    'python3',
    [
      '-c',
      py,
      JSON.stringify(cfg),
      JSON.stringify({
        htmlPath: meta.htmlPath,
        name: meta.name,
        bundlePath: meta.bundlePath,
        size: meta.size,
        files,
        oldFiles: OLD_REMOTE_FILES,
      }),
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) process.exit(result.status || 1);
}

function curl(args) {
  return spawnSync('curl', ['-sS', '-m', '30', ...args], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
}

function verify(meta, apkSizes) {
  console.log(`==> verify ${SITE_ORIGIN}/`);
  const home = curl([SITE_ORIGIN + '/']);
  if (home.status !== 0 || !home.stdout) die('Homepage verify failed (curl).');
  const live = home.stdout.match(/entry-[a-f0-9]+\.js/);
  const clarity = home.stdout.includes(CLARITY_ID);
  console.log('live entry', live ? live[0] : '(missing)');
  if (!live || live[0] !== meta.name) {
    die(`Homepage still points at ${live ? live[0] : 'missing'}; expected ${meta.name}`);
  }
  if (!clarity) die('Homepage lost Clarity id.');

  const adminPage = curl(['-L', SITE_ORIGIN + '/admin']);
  if (adminPage.status !== 0 || !adminPage.stdout || !adminPage.stdout.includes('پنل ادمین')) {
    die('Admin panel verify failed (/admin).');
  }
  console.log('admin /admin ok');

  const health = curl([SITE_ORIGIN + '/health']);
  if (health.status !== 0 || !health.stdout) die('Health endpoint unreachable.');
  console.log('health', health.stdout.trim().slice(0, 280));
  try {
    const parsed = JSON.parse(health.stdout);
    if (parsed.service !== 'dmovie-api') {
      die(`Health is not the Bun API: ${parsed.service || 'unknown'}`);
    }
    if (parsed.mysql && parsed.mysql.ok === false) {
      die(`MySQL unhealthy on host: ${parsed.mysql.detail || 'unknown'}`);
    }
  } catch (err) {
    if (err instanceof SyntaxError) die('Health returned non-JSON');
    throw err;
  }

  const catalog = curl([SITE_ORIGIN + '/api/catalog/version']);
  if (catalog.status !== 0 || !catalog.stdout || catalog.stdout.trim() === 'UNKNOWN') {
    die('Catalog API unhealthy (/api/catalog/version).');
  }
  JSON.parse(catalog.stdout);
  console.log('catalog', catalog.stdout.trim().slice(0, 120));

  for (const [route, size] of Object.entries(apkSizes)) {
    if (!size) continue;
    const head = curl(['-I', '-L', SITE_ORIGIN + route]);
    const body = `${head.stdout || ''}\n${head.stderr || ''}`;
    const lengthMatch = body.match(/content-length:\s*(\d+)/i);
    const statusMatch = body.match(/HTTP\/[\d.]+\s+(\d+)/i);
    const status = statusMatch ? Number(statusMatch[1]) : null;
    const length = lengthMatch ? Number(lengthMatch[1]) : null;
    console.log('download', route, 'status', status, 'length', length, 'expected', size);
    if (status && status >= 400) die(`Download ${route} returned HTTP ${status}`);
    if (length != null && length !== size) {
      die(`Download ${route} size mismatch: live=${length} local=${size}`);
    }
  }
  console.log('verify ok');
}

function main() {
  console.log(dryRun ? '==> deploy-site dry-run' : '==> deploy-site');
  const cfg = dryRun ? null : loadConfig();

  if (!skipFfmpeg) {
    console.log('==> ensure ffmpeg');
    run('node', ['scripts/ensure-host-ffmpeg.cjs']);
  }
  if (!skipBun) {
    console.log('==> ensure bun');
    run('node', ['scripts/ensure-bun.cjs']);
  }
  if (!skipApks) {
    console.log('==> ensure site APKs');
    ensureSiteApks();
  }
  if (!skipExport) {
    console.log('==> expo export -p web');
    run('npx', ['expo', 'export', '-p', 'web'], { cwd: CLIENT_ROOT });
    run('node', ['scripts/write-web-version.cjs'], { cwd: CLIENT_ROOT });
  }
  console.log('==> admin build');
  run('npm', ['run', 'build'], {
    cwd: ADMIN_ROOT,
    env: { ...process.env, VITE_API_ORIGIN: SITE_ORIGIN },
  });
  if (!fs.existsSync(path.join(ADMIN_ROOT, 'dist', 'index.html'))) {
    die('admin/dist/index.html missing — admin build failed');
  }
  if (!skipApks) {
    const distDownloads = path.join(CLIENT_ROOT, 'dist', 'downloads');
    fs.mkdirSync(distDownloads, { recursive: true });
    for (const name of ['android.apk', 'android-tv.apk']) {
      const src = path.join(CLIENT_ROOT, 'public', 'downloads', name);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(distDownloads, name));
    }
  }

  const meta = readBundleMeta();
  const packagePath = writeProductionPackage();
  const files = collectUploadFiles(meta.name, packagePath);
  if (!fs.existsSync(path.join(ROOT, 'passenger.cjs'))) die('Missing passenger.cjs');
  if (!skipBun && !fs.existsSync(path.join(ROOT, 'vendor', 'bun'))) die('Missing vendor/bun');
  if (dryRun) {
    console.log(`==> dry-run ${files.length} upload files, bundle ${meta.name}`);
    console.log('dry-run ok');
    return;
  }
  ftpUpload(cfg, meta, files);

  if (!skipVerify) {
    const apkSizes = {};
    if (!skipApks) {
      for (const [route, name] of [
        ['/downloads/android.apk', 'android.apk'],
        ['/downloads/android-tv.apk', 'android-tv.apk'],
      ]) {
        const local = path.join(CLIENT_ROOT, 'public', 'downloads', name);
        if (fs.existsSync(local)) apkSizes[route] = fs.statSync(local).size;
      }
    }
    verify(meta, apkSizes);
  }
  console.log('deploy ok — site is live');
}

main();
