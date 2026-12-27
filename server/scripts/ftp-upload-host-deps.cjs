/**
 * FTP host Node handlers + node_modules when SSH/npm on cPanel is blocked.
 * Usage: node scripts/ftp-upload-host-deps.cjs
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, '.deploy-ftp.json');

const HOST_FILES = [
  'server.js',
  'package.json',
  'catalogApi.cjs',
  'catalogDb.cjs',
  'v2Api.cjs',
  'authDb.cjs',
  'mysqlDb.cjs',
  'mysqlWorker.cjs',
  'sqlDialect.cjs',
  'catalogFetch.cjs',
  'catalogMediaHosts.cjs',
  'episodeListing.cjs',
  'folderListingProxy.cjs',
  'mediaStream.cjs',
  'update-catalog.cjs',
  'mediaHls.cjs',
  'mkvSubtitles.js',
];

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error('Missing .deploy-ftp.json');
  }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  if (!cfg.host || !cfg.user || !cfg.password) {
    throw new Error('FTP host/user/password required');
  }
  return {
    host: cfg.host,
    port: Number(cfg.port || 21),
    user: cfg.user,
    password: String(cfg.password),
    remoteDir: cfg.remoteDir || '/',
    localDir: path.resolve(ROOT, cfg.localDir || 'host'),
  };
}

const py = `
import json, os, sys, time
from ftplib import FTP
from pathlib import Path
from io import BytesIO

cfg = json.loads(sys.argv[1])
extra = json.loads(sys.argv[2])
local = Path(cfg["localDir"])
remote_root = "/" + str(cfg["remoteDir"]).strip("/")
host_files = extra["hostFiles"]

state = {"ftp": None}

def connect():
    if state["ftp"] is not None:
        try:
            state["ftp"].quit()
        except Exception:
            try:
                state["ftp"].close()
            except Exception:
                pass
    time.sleep(2)
    ftp = FTP()
    ftp.connect(cfg["host"], int(cfg["port"]), timeout=180)
    ftp.login(cfg["user"], cfg["password"])
    ftp.set_pasv(True)
    state["ftp"] = ftp
    return ftp

def ftp_cwd(part):
    state["ftp"].cwd(part)

def ftp_delete_entry(name):
    try:
        state["ftp"].delete(name)
        print("dele", name, flush=True)
        return
    except Exception:
        pass
    try:
        state["ftp"].rmd(name)
        print("rmd", name, flush=True)
    except Exception as err:
        print("skip-delete", name, err, flush=True)

def ensure_cwd(relative):
    parts = [p for p in relative.replace("\\\\", "/").strip("/").split("/") if p]
    state["ftp"].cwd("/")
    for part in parts:
        for _ in range(4):
            try:
                ftp_cwd(part)
                break
            except Exception:
                try:
                    state["ftp"].mkd(part)
                    ftp_cwd(part)
                    break
                except Exception as err:
                    msg = str(err).lower()
                    if "file exists" in msg or "exists" in msg:
                        ftp_delete_entry(part)
                        continue
                    raise

def scrub_node_modules_root():
    parts = [p for p in remote_root.strip("/").split("/") if p] + ["node_modules"]
    state["ftp"].cwd("/")
    for part in parts[:-1]:
        state["ftp"].cwd(part)
    last = parts[-1]
    try:
        state["ftp"].cwd(last)
        state["ftp"].cwd("..")
        ftp_delete_tree(last)
        return
    except Exception:
        ftp_delete_entry(last)

def ftp_delete_tree(name):
    try:
        state["ftp"].cwd(name)
    except Exception:
        ftp_delete_entry(name)
        return
    try:
        children = list(state["ftp"].nlst())
    except Exception:
        state["ftp"].cwd("..")
        ftp_delete_entry(name)
        return
    for raw in children:
        base = raw.rsplit("/", 1)[-1]
        if base in (".", ".."):
            continue
        ftp_delete_tree(base)
    state["ftp"].cwd("..")
    try:
        state["ftp"].rmd(name)
        print("rmd-tree", name, flush=True)
    except Exception as err:
        print("rmd-tree-fail", name, err, flush=True)

def put_file(local_path, remote_rel):
    local_path = Path(local_path)
    remote_rel = remote_rel.replace("\\\\", "/").lstrip("/")
    parts = remote_rel.split("/")
    filename = parts[-1]
    parent = "/".join(parts[:-1])
    size = local_path.stat().st_size
    last_err = None
    for attempt in range(1, 8):
        try:
            if state["ftp"] is None:
                connect()
            ensure_cwd(parent)
            with open(local_path, "rb") as fh:
                state["ftp"].storbinary(f"STOR {filename}", fh, blocksize=256 * 1024)
            remote_size = state["ftp"].size(filename)
            if remote_size != size:
                raise OSError(f"remote size {remote_size} != {size}")
            print("put", remote_rel, size, flush=True)
            return
        except Exception as err:
            last_err = err
            print("retry", attempt, remote_rel, err, flush=True)
            connect()
    raise last_err

connect()
scrub_node_modules_root()
uploaded = 0
for name in host_files:
    src = local / name
    if not src.is_file():
        print("skip-missing", name, flush=True)
        continue
    put_file(src, f"{remote_root}/{name}")
    uploaded += 1

modules = local / "node_modules"
if not modules.is_dir():
    raise SystemExit("host/node_modules missing")
skip_top = {"@types"}
for dirpath, dirnames, filenames in os.walk(modules):
    base = Path(dirpath)
    if base == modules:
        dirnames[:] = [d for d in dirnames if d not in skip_top]
    rel = os.path.relpath(dirpath, modules)
    for name in filenames:
        if name in (".DS_Store", ".package-lock.json"):
            continue
        local_file = Path(dirpath) / name
        if rel == ".":
            remote_rel = f"{remote_root}/node_modules/{name}"
        else:
            remote_rel = f"{remote_root}/node_modules/{rel.replace(os.sep, '/')}/{name}"
        put_file(local_file, remote_rel)
        uploaded += 1

ensure_cwd(f"{remote_root}/tmp")
state["ftp"].storbinary("STOR restart.txt", BytesIO(str(int(time.time())).encode()))
print("restart touched", flush=True)
try:
    state["ftp"].quit()
except Exception:
    pass
print("done", uploaded, flush=True)
`;

function main() {
  const cfg = loadConfig();
  const modulesDir = path.join(cfg.localDir, 'node_modules');
  if (!fs.existsSync(modulesDir)) {
    console.error('Run: cd host && npm ci --omit=dev');
    process.exit(1);
  }
  console.log(`==> FTP deps ${cfg.user}@${cfg.host} → ${cfg.remoteDir}`);
  const result = spawnSync(
    'python3',
    ['-c', py, JSON.stringify(cfg), JSON.stringify({ hostFiles: HOST_FILES })],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 },
  );
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) process.exit(result.status || 1);
}

main();