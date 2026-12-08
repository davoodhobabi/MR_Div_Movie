/**
 * Read a series quality folder (nginx/Apache autoindex) into episode files.
 * Same rules as the in-app folder listing: video files in the folder, or one
 * level of subfolders when the folder itself has no videos.
 */

const ALLOWED_HOST = /^dls\d*\.(?:aparatchi-dlcenter|irankala-dlhost-th|fardadkhodro-host)\.top$/i;
const STORAGE_HOST = /\.hashuresport\.com$/i;
const VIDEO_EXT_RE = /\.(mkv|mp4|m4v|avi|webm)$/i;
const VIDEO_HREF_RE =
  /href\s*=\s*(?:"([^"]+\.(?:mkv|mp4|m4v|avi|webm))"|'([^']+\.(?:mkv|mp4|m4v|avi|webm))'|([^\s>]+\.(?:mkv|mp4|m4v|avi|webm)))/gi;
const DIR_HREF_RE = /href\s*=\s*(?:"([^"]+\/)"|'([^']+\/)'|([^\s>]+\/))/gi;
const FETCH_TIMEOUT_MS = 45_000;
const MAX_SUBFOLDERS = 16;

function withTrailingSlash(url) {
  return url.endsWith('/') ? url : `${url}/`;
}

function decodeHtml(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function allowedFolder(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!ALLOWED_HOST.test(url.hostname) && !STORAGE_HOST.test(url.hostname)) return null;
    return withTrailingSlash(url.toString());
  } catch {
    return null;
  }
}

function collectMatches(re, html) {
  const out = [];
  re.lastIndex = 0;
  let match;
  while ((match = re.exec(html)) !== null) {
    const raw = decodeHtml(match[1] || match[2] || match[3] || '');
    if (raw) out.push(raw);
  }
  return out;
}

function parseAutoIndexHtml(html, folderUrl) {
  const base = withTrailingSlash(folderUrl);
  const episodes = [];
  const subfolders = [];
  const seenFiles = new Set();
  const seenFolders = new Set();

  for (const hrefRaw of collectMatches(VIDEO_HREF_RE, html)) {
    let absolute;
    try {
      absolute = new URL(hrefRaw, base).toString();
    } catch {
      continue;
    }
    let pathname = absolute;
    try {
      pathname = decodeURIComponent(new URL(absolute).pathname);
    } catch {
      // keep the raw absolute url
    }
    if (!VIDEO_EXT_RE.test(pathname)) continue;
    const name = pathname.split('/').pop() || hrefRaw;
    if (!name || seenFiles.has(absolute)) continue;
    seenFiles.add(absolute);
    episodes.push({ name, url: absolute });
  }

  if (episodes.length === 0) {
    for (const hrefRaw of collectMatches(DIR_HREF_RE, html)) {
      if (!hrefRaw || hrefRaw === '../' || hrefRaw === './') continue;
      let absolute;
      try {
        absolute = new URL(hrefRaw, base).toString();
      } catch {
        continue;
      }
      const dirUrl = withTrailingSlash(absolute);
      if (dirUrl === base || seenFolders.has(dirUrl)) continue;
      if (!dirUrl.startsWith(base)) continue;
      seenFolders.add(dirUrl);
      subfolders.push(dirUrl);
    }
  }

  episodes.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );
  subfolders.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { episodes, subfolders };
}

async function fetchHtml(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml,*/*',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      },
      signal: controller.signal,
      redirect: 'follow',
    });
    const html = await response.text();
    if (!response.ok) {
      if (response.status === 503) throw new Error('IRAN_IP_REQUIRED');
      if (response.status === 504) throw new Error('TIMEOUT');
      throw new Error(`HTTP_${response.status}`);
    }
    if (!html || html.length < 20) throw new Error('EMPTY_HTML');
    if (/آی\s*پی\s*داخلی|Service Unavailable/i.test(html) && !VIDEO_EXT_RE.test(html)) {
      throw new Error('IRAN_IP_REQUIRED');
    }
    return html;
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('TIMEOUT');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchEpisodeList(folderUrl) {
  const url = allowedFolder(folderUrl);
  if (!url) return { episodes: [], status: 'skipped' };
  const html = await fetchHtml(url);
  const parsed = parseAutoIndexHtml(html, url);
  if (parsed.episodes.length > 0) {
    return { episodes: parsed.episodes, status: 'ok' };
  }
  const nested = [];
  const seen = new Set();
  const targets = parsed.subfolders.slice(0, MAX_SUBFOLDERS);
  await Promise.all(
    targets.map(async (sub) => {
      try {
        const childHtml = await fetchHtml(sub);
        const child = parseAutoIndexHtml(childHtml, sub);
        for (const episode of child.episodes) {
          if (seen.has(episode.url)) continue;
          seen.add(episode.url);
          nested.push(episode);
        }
      } catch {
        // One subfolder can fail; the others may still list episodes.
      }
    }),
  );
  nested.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );
  if (nested.length === 0) return { episodes: [], status: 'empty' };
  return { episodes: nested, status: 'ok' };
}

module.exports = {
  allowedFolder,
  fetchEpisodeList,
  withTrailingSlash,
};
