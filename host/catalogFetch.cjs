const https = require('https');
const dns = require('dns');
const { spawnSync } = require('child_process');
const { URL } = require('url');

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const publicDns = new dns.promises.Resolver();
publicDns.setServers(['8.8.8.8', '1.1.1.1', '94.140.14.14']);

const resolvedIp = new Map();

function refererFor(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}/`;
  } catch {
    return 'https://movie.mr-div.ir/';
  }
}

async function resolveCatalogHost(hostname) {
  const key = String(hostname || '').toLowerCase();
  if (!key) throw new Error('BAD_HOST');
  const cached = resolvedIp.get(key);
  if (cached) return cached;
  let ip = '';
  try {
    const records = await publicDns.resolve4(key);
    ip = records[0] || '';
  } catch {
    /* fallback below */
  }
  if (!ip) {
    const looked = await dns.promises.lookup(key, { family: 4 });
    ip = looked.address;
  }
  if (!ip) throw new Error('DNS_FAIL');
  resolvedIp.set(key, ip);
  return ip;
}

function lookupCatalog(hostname, _options, callback) {
  resolveCatalogHost(hostname)
    .then((address) => callback(null, address, 4))
    .catch((err) => callback(err instanceof Error ? err : new Error(String(err))));
}

function httpsRange(url, start, end, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 10) {
      reject(new Error('REDIRECT'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    if (parsed.protocol !== 'https:') {
      reject(new Error('BAD_PROTOCOL'));
      return;
    }
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          Range: `bytes=${start}-${end}`,
          'User-Agent': USER_AGENT,
          Accept: '*/*',
          Referer: refererFor(url),
          Host: parsed.hostname,
          Connection: 'close',
        },
        lookup: lookupCatalog,
        servername: parsed.hostname,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          resolve(httpsRange(next, start, end, redirects + 1));
          return;
        }
        if (status !== 206 && status !== 200) {
          res.resume();
          reject(new Error(`HTTP_${status}`));
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            body: Buffer.concat(chunks),
            status,
            finalUrl: url,
            contentRange: res.headers['content-range'] || '',
            contentType: res.headers['content-type'] || 'application/octet-stream',
          }),
        );
        res.on('error', reject);
      },
    );
    req.setTimeout(90_000, () => {
      req.destroy(new Error('TIMEOUT'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function curlRange(url, start, end) {
  const parsed = new URL(url);
  const ip = await resolveCatalogHost(parsed.hostname);
  const port = parsed.port || '443';
  const args = [
    '-sS',
    '-f',
    '-L',
    '-r',
    `${start}-${end}`,
    '-A',
    USER_AGENT,
    '-H',
    `Referer: ${refererFor(url)}`,
    '--resolve',
    `${parsed.hostname}:${port}:${ip}`,
    '--connect-timeout',
    '25',
    '--max-time',
    '90',
    '-o',
    '-',
    url,
  ];
  const result = spawnSync('curl', args, {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const detail = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString('utf8').trim()
      : String(result.stderr || '');
    throw new Error(detail ? `CURL_${detail.slice(0, 120)}` : 'CURL_FAIL');
  }
  return {
    body: result.stdout,
    status: 206,
    finalUrl: url,
    contentRange: '',
    contentType: 'application/octet-stream',
  };
}

async function fetchRange(url, start, end) {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Range: `bytes=${start}-${end}`,
      'User-Agent': USER_AGENT,
      Referer: refererFor(url),
    },
    redirect: 'follow',
  });
  if (!response.ok && response.status !== 206) {
    throw new Error(`HTTP_${response.status}`);
  }
  const body = Buffer.from(await response.arrayBuffer());
  return {
    body,
    status: response.status,
    finalUrl: response.url || url,
    contentRange: response.headers.get('content-range') || '',
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

async function fetchCatalogBytes(url, start, end, signal) {
  if (signal?.aborted) throw new Error('ABORT');
  const safeStart = Math.max(0, Number(start) || 0);
  const safeEnd = Math.max(safeStart, Number(end) || safeStart);
  const failures = [];
  const strategies = [
    () => curlRange(url, safeStart, safeEnd),
    () => httpsRange(url, safeStart, safeEnd),
    () => fetchRange(url, safeStart, safeEnd),
  ];
  for (const run of strategies) {
    if (signal?.aborted) throw new Error('ABORT');
    try {
      const result = await Promise.resolve(run());
      if (result?.body?.length) return result;
      failures.push('EMPTY');
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(failures.join(' | ') || 'FETCH_FAIL');
}

async function fetchCatalogRange(url, start, length, signal) {
  const safeStart = Math.max(0, Number(start) || 0);
  const safeLen = Math.max(1, Number(length) || 1);
  const end = safeStart + safeLen - 1;
  const result = await fetchCatalogBytes(url, safeStart, end, signal);
  return new Uint8Array(result.body);
}

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

function httpsDocument(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 10) {
      reject(new Error('REDIRECT'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    if (parsed.protocol !== 'https:') {
      reject(new Error('BAD_PROTOCOL'));
      return;
    }
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,*/*',
          Referer: refererFor(url),
          Host: parsed.hostname,
          Connection: 'close',
        },
        lookup: lookupCatalog,
        servername: parsed.hostname,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          resolve(httpsDocument(next, redirects + 1));
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_DOCUMENT_BYTES) {
            res.destroy();
            reject(new Error('TOO_LARGE'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({
            body: Buffer.concat(chunks),
            status: status || 200,
            finalUrl: url,
            contentType: res.headers['content-type'] || 'text/html; charset=utf-8',
          }),
        );
        res.on('error', reject);
      },
    );
    req.setTimeout(120_000, () => {
      req.destroy(new Error('TIMEOUT'));
    });
    req.on('error', reject);
    req.end();
  });
}

async function curlDocument(url) {
  const parsed = new URL(url);
  const ip = await resolveCatalogHost(parsed.hostname);
  const port = parsed.port || '443';
  const args = [
    '-sS',
    '-L',
    '-A',
    USER_AGENT,
    '-H',
    `Accept: text/html,application/xhtml+xml,*/*`,
    '-H',
    `Referer: ${refererFor(url)}`,
    '--resolve',
    `${parsed.hostname}:${port}:${ip}`,
    '--connect-timeout',
    '25',
    '--max-time',
    '120',
    '--max-filesize',
    String(MAX_DOCUMENT_BYTES),
    '-w',
    '\\n%{http_code}',
    '-o',
    '-',
    url,
  ];
  const result = spawnSync('curl', args, {
    encoding: 'buffer',
    maxBuffer: MAX_DOCUMENT_BYTES + 4096,
  });
  if (result.error) {
    throw result.error;
  }
  const raw = result.stdout || Buffer.alloc(0);
  const statusMatch = /(\d{3})\s*$/.exec(
    raw.subarray(Math.max(0, raw.length - 8)).toString('utf8'),
  );
  let status = result.status === 0 ? 200 : 0;
  let body = raw;
  if (statusMatch) {
    status = Number(statusMatch[1]) || status;
    body = raw.subarray(0, raw.length - statusMatch[0].length);
  }
  if (result.status !== 0 && body.length === 0) {
    const detail = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString('utf8').trim()
      : String(result.stderr || '');
    throw new Error(detail ? `CURL_${detail.slice(0, 120)}` : 'CURL_FAIL');
  }
  if (!body.length) throw new Error('EMPTY');
  return {
    body,
    status,
    finalUrl: url,
    contentType: 'text/html; charset=utf-8',
  };
}

async function fetchDocument(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml,*/*',
      'User-Agent': USER_AGENT,
      Referer: refererFor(url),
    },
    redirect: 'follow',
  });
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length > MAX_DOCUMENT_BYTES) throw new Error('TOO_LARGE');
  return {
    body,
    status: response.status,
    finalUrl: response.url || url,
    contentType: response.headers.get('content-type') || 'text/html; charset=utf-8',
  };
}

async function fetchCatalogDocument(url, signal) {
  if (signal?.aborted) throw new Error('ABORT');
  const failures = [];
  const strategies = [
    () => curlDocument(url),
    () => httpsDocument(url),
    () => fetchDocument(url),
  ];
  for (const run of strategies) {
    if (signal?.aborted) throw new Error('ABORT');
    try {
      const result = await Promise.resolve(run());
      if (result?.body?.length) return result;
      failures.push('EMPTY');
    } catch (err) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(failures.join(' | ') || 'FETCH_FAIL');
}

module.exports = {
  USER_AGENT,
  refererFor,
  fetchCatalogBytes,
  fetchCatalogRange,
  fetchCatalogDocument,
};