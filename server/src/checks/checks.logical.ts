import type { CheckResult } from './checks.type.ts';

function origin() {
  return String(process.env.CHECK_ORIGIN || 'https://movie.mr-div.ir').replace(/\/$/, '');
}

function webOrigin() {
  return String(process.env.CHECK_WEB_ORIGIN || origin()).replace(/\/$/, '');
}

function asRecord(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

async function readJson(url: string, init?: RequestInit, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: response.status, body, headers: response.headers, text };
  } finally {
    clearTimeout(timer);
  }
}

function firstUrl(title: Record<string, unknown>) {
  const urls = Array.isArray(title.urls) ? title.urls : [];
  for (const row of urls) {
    const item = asRecord(row);
    if (typeof item.url === 'string' && item.url.startsWith('http')) return item.url;
  }
  const seasons = Array.isArray(title.seasons) ? title.seasons : [];
  for (const season of seasons) {
    const options = Array.isArray(asRecord(season).options) ? (asRecord(season).options as unknown[]) : [];
    for (const option of options) {
      const folder = asRecord(option).folderUrl;
      if (typeof folder === 'string' && folder.startsWith('http')) return folder;
      const episodes = Array.isArray(asRecord(option).episodes)
        ? (asRecord(option).episodes as unknown[])
        : [];
      for (const episode of episodes) {
        const url = asRecord(episode).url;
        if (typeof url === 'string' && url.startsWith('http')) return url;
      }
    }
  }
  return '';
}

function firstFolder(title: Record<string, unknown>) {
  const seasons = Array.isArray(title.seasons) ? title.seasons : [];
  for (const season of seasons) {
    const options = Array.isArray(asRecord(season).options) ? (asRecord(season).options as unknown[]) : [];
    for (const option of options) {
      const folder = asRecord(option).folderUrl;
      if (typeof folder === 'string' && folder.startsWith('http')) return folder;
    }
  }
  return '';
}

function episodeCount(title: Record<string, unknown>) {
  let count = 0;
  const seasons = Array.isArray(title.seasons) ? title.seasons : [];
  for (const season of seasons) {
    const options = Array.isArray(asRecord(season).options) ? (asRecord(season).options as unknown[]) : [];
    for (const option of options) {
      const episodes = Array.isArray(asRecord(option).episodes)
        ? (asRecord(option).episodes as unknown[])
        : [];
      count += episodes.length;
      const marked = Number(asRecord(option).episodeCount || 0);
      if (marked > count) count = marked;
    }
  }
  return count;
}

async function monitorTokens(base: string) {
  const email = String(process.env.MONITOR_EMAIL || 'monitor@dmovie.local').trim().toLowerCase();
  const password = String(process.env.MONITOR_PASSWORD || 'dmovie-monitor-12');
  const login = await readJson(`${base}/api/v2/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  let tokens = asRecord(login.body);
  if (login.status >= 200 && login.status < 300 && String(tokens.accessToken || '').length > 10) {
    return { ok: true, access: String(tokens.accessToken), media: String(tokens.mediaToken || ''), detail: 'login' };
  }
  const registered = await readJson(`${base}/api/v2/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  tokens = asRecord(registered.body);
  const ok =
    registered.status >= 200 &&
    registered.status < 300 &&
    String(tokens.accessToken || '').length > 10;
  return {
    ok,
    access: String(tokens.accessToken || ''),
    media: String(tokens.mediaToken || ''),
    detail: ok ? 'register' : `login ${login.status} register ${registered.status}`,
  };
}

export async function runServerChecks(): Promise<CheckResult[]> {
  const base = origin();
  const results: CheckResult[] = [];

  try {
    const health = await readJson(`${base}/health`);
    const body = asRecord(health.body);
    results.push({
      name: 'سلامت سرور',
      ok: health.status === 200 && body.ok === true,
      detail: `status ${health.status}`,
    });
  } catch (err) {
    results.push({
      name: 'سلامت سرور',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
    return results;
  }

  let access = '';
  let media = '';
  try {
    const auth = await monitorTokens(base);
    access = auth.access;
    media = auth.media;
    results.push({ name: 'لاگین', ok: auth.ok, detail: auth.detail });
  } catch (err) {
    results.push({
      name: 'لاگین',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
    return results;
  }

  const authHeader = { Authorization: `Bearer ${access}` };

  try {
    const movies = await readJson(`${base}/api/v2/catalog/page?type=movie&offset=0&limit=8`, {
      headers: authHeader,
    });
    const items = Array.isArray(asRecord(movies.body).items) ? (asRecord(movies.body).items as unknown[]) : [];
    results.push({
      name: 'لود فیلم‌ها',
      ok: movies.status === 200 && items.length > 0,
      detail: `status ${movies.status} items ${items.length}`,
    });
  } catch (err) {
    results.push({
      name: 'لود فیلم‌ها',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  let seriesId = 'tt0944947';
  try {
    const series = await readJson(`${base}/api/v2/catalog/page?type=series&offset=0&limit=8`, {
      headers: authHeader,
    });
    const items = Array.isArray(asRecord(series.body).items) ? (asRecord(series.body).items as unknown[]) : [];
    const first = asRecord(items[0]);
    if (typeof first.imdbId === 'string') seriesId = first.imdbId;
    results.push({
      name: 'لود سریال‌ها',
      ok: series.status === 200 && items.length > 0,
      detail: `status ${series.status} items ${items.length}`,
    });
  } catch (err) {
    results.push({
      name: 'لود سریال‌ها',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  let movieUrl = '';
  try {
    const title = await readJson(`${base}/api/v2/catalog/title/tt0111161`, { headers: authHeader });
    const body = asRecord(title.body);
    movieUrl = firstUrl(body);
    results.push({
      name: 'جزئیات فیلم',
      ok: title.status === 200 && movieUrl.length > 8,
      detail: `status ${title.status}`,
    });
  } catch (err) {
    results.push({
      name: 'جزئیات فیلم',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  let folderUrl = '';
  try {
    const title = await readJson(`${base}/api/v2/catalog/title/${seriesId}`, { headers: authHeader });
    const body = asRecord(title.body);
    folderUrl = firstFolder(body);
    const episodes = episodeCount(body);
    results.push({
      name: 'قسمت‌های سریال',
      ok: title.status === 200 && (episodes > 0 || folderUrl.length > 8),
      detail: `status ${title.status} episodes ${episodes}`,
    });
  } catch (err) {
    results.push({
      name: 'قسمت‌های سریال',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  if (folderUrl) {
    try {
      const listing = await readJson(
        `${base}/api/v2/episodes?url=${encodeURIComponent(folderUrl)}&mt=${encodeURIComponent(media)}`,
        undefined,
        120000,
      );
      const html = typeof listing.body === 'string' ? listing.body : listing.text;
      results.push({
        name: 'لیست قسمت‌ها',
        ok: listing.status === 200 && html.length > 40,
        detail: `status ${listing.status} bytes ${html.length}`,
      });
    } catch (err) {
      results.push({
        name: 'لیست قسمت‌ها',
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  } else {
    results.push({ name: 'لیست قسمت‌ها', ok: false, detail: 'folder missing' });
  }

  try {
    const home = await readJson(`${webOrigin()}/`, undefined, 20000);
    const html = typeof home.body === 'string' ? home.body : home.text;
    const looksHtml = /<html|mrdiv|root/i.test(html);
    results.push({
      name: 'صفحه مرورگر',
      ok: home.status === 200 && looksHtml,
      detail: `status ${home.status}`,
    });
  } catch (err) {
    results.push({
      name: 'صفحه مرورگر',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  if (movieUrl) {
    try {
      const resolved = await readJson(
        `${base}/api/v2/media-resolve?url=${encodeURIComponent(movieUrl)}&mt=${encodeURIComponent(media)}`,
        undefined,
        120000,
      );
      const url = String(asRecord(resolved.body).url || '');
      const redirected = resolved.status === 200 && url.startsWith('https://');
      const proxied = resolved.status === 502 && String(asRecord(resolved.body).error || '') === 'NO_REDIRECT';
      results.push({
        name: 'لود فیلم در مرورگر',
        ok: redirected || proxied,
        detail: `status ${resolved.status}${proxied ? ' proxy' : ''}`,
      });
    } catch (err) {
      results.push({
        name: 'لود فیلم در مرورگر',
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      const range = await fetch(
        `${base}/api/v2/media-range?url=${encodeURIComponent(movieUrl)}&mt=${encodeURIComponent(media)}`,
        { headers: { Range: 'bytes=0-1023' }, signal: AbortSignal.timeout(120000) },
      );
      const bytes = (await range.arrayBuffer()).byteLength;
      results.push({
        name: 'استریم فیلم',
        ok: (range.status === 200 || range.status === 206) && bytes > 0,
        detail: `status ${range.status} bytes ${bytes}`,
      });
    } catch (err) {
      results.push({
        name: 'استریم فیلم',
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      const hls = await readJson(
        `${base}/api/v2/media-hls?url=${encodeURIComponent(movieUrl)}&meta=1&mt=${encodeURIComponent(media)}`,
        undefined,
        180000,
      );
      results.push({
        name: 'پخش HLS',
        ok: hls.status === 200,
        detail: `status ${hls.status}`,
      });
    } catch (err) {
      results.push({
        name: 'پخش HLS',
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  } else {
    results.push({ name: 'لود فیلم در مرورگر', ok: false, detail: 'movie url missing' });
    results.push({ name: 'استریم فیلم', ok: false, detail: 'movie url missing' });
    results.push({ name: 'پخش HLS', ok: false, detail: 'movie url missing' });
  }

  try {
    const poster = await fetch(
      `${base}/api/v2/poster-image?id=tt0111161&mt=${encodeURIComponent(media)}`,
      { signal: AbortSignal.timeout(30000) },
    );
    results.push({
      name: 'پوستر',
      ok: poster.status === 200 && (poster.headers.get('content-type') || '').includes('image'),
      detail: `status ${poster.status}`,
    });
  } catch (err) {
    results.push({
      name: 'پوستر',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const favorites = await readJson(`${base}/api/v2/favorites`, { headers: authHeader });
    results.push({
      name: 'علاقه‌مندی‌ها',
      ok: favorites.status === 200 && Array.isArray(favorites.body),
      detail: `status ${favorites.status}`,
    });
  } catch (err) {
    results.push({
      name: 'علاقه‌مندی‌ها',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const progress = await readJson(`${base}/api/v2/progress`, { headers: authHeader });
    results.push({
      name: 'ادامه پخش',
      ok: progress.status === 200,
      detail: `status ${progress.status}`,
    });
  } catch (err) {
    results.push({
      name: 'ادامه پخش',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return results;
}

export function formatCheckReport(results: CheckResult[]) {
  const failed = results.filter((item) => !item.ok);
  const lines = [
    failed.length === 0 ? 'چک سرور اوکی بود' : 'چک سرور اوکی نبود',
    `زمان: ${new Date().toISOString()}`,
    `مبدأ: ${origin()}`,
    `وب: ${webOrigin()}`,
    '',
    ...results.map((item) => `${item.ok ? 'اوکی' : 'ناموفق'} | ${item.name} | ${item.detail}`),
  ];
  return { ok: failed.length === 0, text: lines.join('\n') };
}

export function checkOrigin() {
  return origin();
}
