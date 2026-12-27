const LEGACY_TOP_RE =
  /^dls\d*\.(?:aparatchi-dlcenter|irankala-dlhost-th|fardadkhodro-host)\.top$/i;
const STORAGE_RE = /\.hashuresport\.com$/i;
const DONAYE_PATH_RE = /\/DonyayeSerial\//i;
const CDN_MIRROR_RE = /^dls\d*\.[a-z0-9.-]+\.(?:top|icu|com)$/i;

function isStorageHost(hostname: string) {
  return STORAGE_RE.test(String(hostname || ''));
}

function isLegacyTopHost(hostname: string) {
  return LEGACY_TOP_RE.test(String(hostname || ''));
}

function isCatalogMediaHostname(hostname: string) {
  const host = String(hostname || '');
  if (!host) return false;
  if (isLegacyTopHost(host)) return true;
  if (isStorageHost(host)) return true;
  return CDN_MIRROR_RE.test(host);
}

function isKnownVideoHost(hostname: string) {
  return isCatalogMediaHostname(hostname);
}

function allowedCatalogMediaUrl(raw: unknown) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (!isCatalogMediaHostname(url.hostname)) return null;
    if (!isStorageHost(url.hostname) && !DONAYE_PATH_RE.test(url.pathname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export {
  allowedCatalogMediaUrl,
  isCatalogMediaHostname,
  isKnownVideoHost,
  isLegacyTopHost,
  isStorageHost,
};
