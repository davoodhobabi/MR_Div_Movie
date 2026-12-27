const http = require('http');
const https = require('https');
const dns = require('dns');
const { spawn } = require('child_process');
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

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function resolveCatalogHost(hostname) {
  const key = String(hostname || '').toLowerCase();
  if (!key) throw new Error('BAD_HOST');
  const cached = resolvedIp.get(key);
  if (cached) return cached;
  let ip = '';
  try {
    const records = await withTimeout(publicDns.resolve4(key), 4000, 'DNS_TIMEOUT');
    ip = records[0] || '';
  } catch {
    /* fallback below */
  }
  if (!ip) {
    const looked = await withTimeout(
      dns.promises.lookup(key, { family: 4 }),
      4000,
      'DNS_TIMEOUT',
    );
    ip = looked.address;
  }
  if (!ip) throw new Error('DNS_FAIL');
  resolvedIp.set(key, ip);
  return ip;
}

function lookupCatalog(hostname, options, callback) {
  resolveCatalogHost(hostname)
    .then((address) => {
      if (options && options.all) {
        callback(null, [{ address, family: 4 }]);
        return;
      }
      callback(null, address, 4);
    })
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

function spawnCurl(args, maxBuffer) {
  return new Promise((resolve, reject) => {
    const child = spawn('curl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    const errChunks = [];
    let size = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBuffer) {
        child.kill('SIGKILL');
        fail(new Error('TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => errChunks.push(chunk));
    child.on('error', fail);
    child.on('close', (status) => {
      if (settled) return;
      settled = true;
      resolve({
        status,
        stdout: Buffer.concat(chunks),
        stderr: Buffer.concat(errChunks),
      });
    });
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
  const result = await spawnCurl(args, 64 * 1024 * 1024);
  if (result.status !== 0) {
    const detail = result.stderr.toString('utf8').trim();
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
  const result = await spawnCurl(args, MAX_DOCUMENT_BYTES + 4096);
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
    const detail = result.stderr.toString('utf8').trim();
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

const { allowedCatalogMediaUrl } = require('./catalogMediaHosts.cjs');

let mediaProxyPort = 0;
let mediaProxyReady = null;

function allowedProxyTarget(raw) {
  return allowedCatalogMediaUrl(raw);
}

function pipeCatalogHttps(target, clientReq, clientRes, redirects = 0) {
  if (redirects > 10) {
    clientRes.statusCode = 502;
    clientRes.end();
    return;
  }
  const parsed = new URL(target);
  const headers = {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    Referer: refererFor(target),
    Host: parsed.hostname,
    Connection: 'close',
  };
  if (clientReq.headers.range) headers.Range = clientReq.headers.range;
  const upstream = https.request(
    {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: `${parsed.pathname}${parsed.search}`,
      method: clientReq.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      lookup: lookupCatalog,
      servername: parsed.hostname,
    },
    (incoming) => {
      const status = incoming.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && incoming.headers.location) {
        incoming.resume();
        const next = new URL(incoming.headers.location, target).toString();
        pipeCatalogHttps(next, clientReq, clientRes, redirects + 1);
        return;
      }
      clientRes.statusCode = status || 502;
      const pass = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
      for (const key of pass) {
        if (incoming.headers[key]) clientRes.setHeader(key, incoming.headers[key]);
      }
      if (clientReq.method === 'HEAD') {
        incoming.resume();
        clientRes.end();
        return;
      }
      incoming.pipe(clientRes);
    },
  );
  upstream.setTimeout(120_000, () => {
    upstream.destroy(new Error('TIMEOUT'));
  });
  upstream.on('error', () => {
    if (!clientRes.headersSent) {
      clientRes.statusCode = 502;
      clientRes.end();
    } else {
      clientRes.destroy();
    }
  });
  clientRes.on('close', () => {
    if (!clientRes.writableEnded) upstream.destroy();
  });
  upstream.end();
}

function ensureMediaProxy() {
  if (mediaProxyPort) return Promise.resolve(mediaProxyPort);
  if (mediaProxyReady) return mediaProxyReady;
  mediaProxyReady = withTimeout(
    new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        try {
          const parsed = new URL(req.url || '/', 'http://127.0.0.1');
          const target = allowedProxyTarget(parsed.searchParams.get('url') || '');
          if (parsed.pathname !== '/media' || !target) {
            res.statusCode = 400;
            res.end();
            return;
          }
          pipeCatalogHttps(target, req, res);
        } catch {
          res.statusCode = 400;
          res.end();
        }
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        mediaProxyPort = address && typeof address === 'object' ? address.port : 0;
        if (!mediaProxyPort) {
          reject(new Error('PROXY_PORT'));
          return;
        }
        resolve(mediaProxyPort);
      });
    }),
    2500,
    'PROXY_TIMEOUT',
  ).catch((err) => {
    mediaProxyReady = null;
    throw err;
  });
  return mediaProxyReady;
}

async function ffmpegHttpsInput(target) {
  const raw = String(target || '').trim();
  if (!/^https:\/\//i.test(raw)) {
    return {
      url: raw,
      headers: `User-Agent: ${USER_AGENT}\r\nReferer: ${refererFor(raw)}\r\n`,
    };
  }
  try {
    const port = await ensureMediaProxy();
    return {
      url: `http://127.0.0.1:${port}/media?url=${encodeURIComponent(raw)}`,
      headers: '',
    };
  } catch {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return {
        url: raw,
        headers: `User-Agent: ${USER_AGENT}\r\nReferer: ${refererFor(raw)}\r\n`,
      };
    }
    const host = parsed.hostname;
    const headers = `Host: ${host}\r\nUser-Agent: ${USER_AGENT}\r\nReferer: ${refererFor(raw)}\r\n`;
    try {
      const ip = await resolveCatalogHost(host);
      const url = `https://${ip}${parsed.pathname}${parsed.search}`;
      return { url, headers };
    } catch {
      return { url: raw, headers };
    }
  }
}

module.exports = {
  USER_AGENT,
  refererFor,
  ffmpegHttpsInput,
  fetchCatalogBytes,
  fetchCatalogRange,
  fetchCatalogDocument,
};