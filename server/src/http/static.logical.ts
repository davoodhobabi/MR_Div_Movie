import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT, SIBLING_APP_ROOT } from '../env.logical.ts';
import type { StaticFileResult } from './static.type.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
};

const DOWNLOAD_FILES: Record<string, string> = {
  '/downloads/android.apk': 'android.apk',
  '/downloads/android-tv.apk': 'android-tv.apk',
};

export function distRoot() {
  const configured = String(process.env.DMOVIE_DIST || '').trim();
  if (configured) return path.resolve(configured);
  const localDist = path.join(PROJECT_ROOT, 'dist');
  if (fs.existsSync(path.join(localDist, 'index.html'))) return localDist;
  return path.join(SIBLING_APP_ROOT, 'dist');
}

export function adminDistRoot() {
  const configured = String(process.env.DMOVIE_ADMIN_DIST || '').trim();
  if (configured) return path.resolve(configured);
  const localAdmin = path.join(PROJECT_ROOT, 'admin');
  if (fs.existsSync(path.join(localAdmin, 'index.html'))) return localAdmin;
  return path.join(PROJECT_ROOT, '..', 'admin', 'dist');
}

function cacheControlFor(filePath: string) {
  const base = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html' || base === 'sw.js' || base === 'manifest.json' || base === 'version.json') {
    return 'no-store';
  }
  return 'public, max-age=31536000, immutable';
}

function contentTypeFor(filePath: string) {
  const base = path.basename(filePath);
  if (base === 'manifest.json') return 'application/manifest+json; charset=utf-8';
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function safeDistFile(urlPath: string) {
  const decoded = decodeURIComponent(urlPath.split('?')[0] || '/');
  const relative = decoded.replace(/^\/+/, '');
  const root = distRoot();
  if (!relative) return path.join(root, 'index.html');
  const full = path.normalize(path.join(root, relative));
  if (!full.startsWith(root)) return null;
  return full;
}

export function resolveDownload(pathname: string): StaticFileResult | null {
  const mapped = DOWNLOAD_FILES[pathname];
  if (!mapped) return null;
  const filePath = path.join(distRoot(), 'downloads', mapped);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return null;
  return {
    filePath,
    contentType: MIME['.apk'],
    cacheControl: 'public, max-age=3600',
    downloadName: mapped,
  };
}

export function resolveAdminStatic(pathname: string): StaticFileResult | null {
  if (pathname !== '/admin' && !pathname.startsWith('/admin/')) return null;
  const root = adminDistRoot();
  const indexPath = path.join(root, 'index.html');
  if (!fs.existsSync(indexPath)) return null;
  const relative = pathname === '/admin' || pathname === '/admin/' ? 'index.html' : pathname.slice('/admin/'.length);
  const full = path.normalize(path.join(root, relative));
  if (!full.startsWith(root)) return null;
  if (fs.existsSync(full) && fs.statSync(full).isFile()) {
    return {
      filePath: full,
      contentType: contentTypeFor(full),
      cacheControl: cacheControlFor(full),
    };
  }
  return {
    filePath: indexPath,
    contentType: MIME['.html'],
    cacheControl: 'no-store',
  };
}

export function resolveStatic(pathname: string): StaticFileResult | null {
  const admin = resolveAdminStatic(pathname);
  if (admin) return admin;
  const filePath = safeDistFile(pathname);
  if (!filePath) return null;
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    return {
      filePath,
      contentType: contentTypeFor(filePath),
      cacheControl: cacheControlFor(filePath),
    };
  }
  const indexPath = path.join(distRoot(), 'index.html');
  if (!fs.existsSync(indexPath)) return null;
  return {
    filePath: indexPath,
    contentType: MIME['.html'],
    cacheControl: 'no-store',
  };
}

export function fileResponse(result: StaticFileResult, method: string) {
  const stat = fs.statSync(result.filePath);
  const headers = new Headers({
    'Content-Type': result.contentType,
    'Cache-Control': result.cacheControl,
    'Content-Length': String(stat.size),
  });
  if (result.downloadName) {
    headers.set('Content-Disposition', `attachment; filename="${result.downloadName}"`);
  }
  if (method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }
  return new Response(Bun.file(result.filePath), { status: 200, headers });
}
