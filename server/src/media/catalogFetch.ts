import type { CompatRequest, CompatResponse } from '../http/http.type.ts';
import { URL } from 'node:url';
import { allowedCatalogMediaUrl } from './catalogMediaHosts.ts';
import { runCaptured } from '../proc/proc.logical.ts';
import * as http from 'node:http';
import * as https from 'node:https';
import * as dns from 'node:dns';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const publicDns = new dns.promises.Resolver();
publicDns.setServers(['8.8.8.8', '1.1.1.1', '94.140.14.14']);

const resolvedIp = new Map();

function refererFor(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}/`;
  } catch {
    return 'https://movie.mr-div.ir/';
  }
}

function withTimeout(promise: Promise<any>, ms: number, label: string) {
  return new Promise((resolve: any, reject: any) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value: unknown) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function resolveCatalogHost(hostname: string) {
  const key = String(hostname || '').toLowerCase();
  if (!key) throw new Error('BAD_HOST');
  const cached = resolvedIp.get(key);
  if (cached) return cached;
  let ip = '';
  try {
    const records = (await withTimeout(publicDns.resolve4(key), 4000, 'DNS_TIMEOUT')) as string[];
    ip = records[0] || '';
  } catch {
  }
  if (!ip) {
    const looked = (await withTimeout(
      dns.promises.lookup(key, { family: 4 }),
      4000,
      'DNS_TIMEOUT',
    )) as { address: string };
    ip = looked.address;
  }
  if (!ip) throw new Error('DNS_FAIL');
  resolvedIp.set(key, ip);
  return ip;
}

function lookupCatalog(hostname: string, options: any, callback: (...args: any[]) => void) {
  resolveCatalogHost(hostname)
    .then((address: any) => {
      if (options && options.all) {
        callback(null, [{ address, family: 4 }]);
        return;
      }
      callback(null, address, 4);
    })
    .catch((err: unknown) => callback(err instanceof Error ? err : new Error(String(err))));
}

function httpsRange(url: string, start: number, end: number, redirects: number = 0) {
  return new Promise((resolve: any, reject: any) => {
    if (redirects > 10) {
      reject(new Error('REDIRECT'));
      return;
    }
    let parsed: any;
    try {
      parsed = new URL(url);
    } catch (err: any) {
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
      (res: any) => {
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
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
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

async function spawnCurl(args: string[], maxBuffer: number) {
  return runCaptured(['curl', ...args], { maxStdout: maxBuffer });
}

async function curlRange(url: string, start: number, end: number) {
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

async function fetchRange(url: string, start: number, end: number) {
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

async function fetchCatalogBytes(url: string, start: number, end: number, signal: AbortSignal | undefined): Promise<{ body: Buffer; status?: number; contentType?: string; finalUrl?: string; contentRange?: string }> {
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
      const result = (await Promise.resolve(run())) as { body?: Buffer; status?: number; contentType?: string; finalUrl?: string; contentRange?: string };
      if (result?.body?.length) return result as { body: Buffer; status?: number; contentType?: string; finalUrl?: string; contentRange?: string };
      failures.push('EMPTY');
    } catch (err: any) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(failures.join(' | ') || 'FETCH_FAIL');
}

async function fetchCatalogRange(url: string, start: number, length: number, signal: AbortSignal | undefined) {
  const safeStart = Math.max(0, Number(start) || 0);
  const safeLen = Math.max(1, Number(length) || 1);
  const end = safeStart + safeLen - 1;
  const result = await fetchCatalogBytes(url, safeStart, end, signal);
  return new Uint8Array(result.body);
}

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

function httpsDocument(url: string, redirects: number = 0) {
  return new Promise((resolve: any, reject: any) => {
    if (redirects > 10) {
      reject(new Error('REDIRECT'));
      return;
    }
    let parsed: any;
    try {
      parsed = new URL(url);
    } catch (err: any) {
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
      (res: any) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          resolve(httpsDocument(next, redirects + 1));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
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

async function curlDocument(url: string) {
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

async function fetchDocument(url: string) {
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

async function fetchCatalogDocument(url: string, signal: AbortSignal | undefined) {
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
      const result = (await Promise.resolve(run())) as { body?: Buffer; status?: number; contentType?: string; finalUrl?: string; contentRange?: string };
      if (result?.body?.length) return result as { body: Buffer; status?: number; contentType?: string; finalUrl?: string; contentRange?: string };
      failures.push('EMPTY');
    } catch (err: any) {
      failures.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new Error(failures.join(' | ') || 'FETCH_FAIL');
}

let mediaProxyPort = 0;
let mediaProxyReady: Promise<number> | null = null;

function allowedProxyTarget(raw: unknown) {
  return allowedCatalogMediaUrl(raw);
}

function pipeCatalogHttps(target: string, clientReq: CompatRequest, clientRes: CompatResponse, redirects: number = 0) {
  if (redirects > 10) {
    clientRes.statusCode = 502;
    clientRes.end();
    return;
  }
  const parsed = new URL(target);
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: '*/*',
    Referer: refererFor(target),
    Host: parsed.hostname,
    Connection: 'close',
  };
  if (clientReq.headers.range) headers.Range = String(clientReq.headers.range);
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
    (incoming: any) => {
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
    new Promise<number>((resolve, reject) => {
      const server = http.createServer((req: any, res: any) => {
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
  ).then((port) => Number(port)).catch((err: unknown) => {
    mediaProxyReady = null;
    throw err;
  });
  return mediaProxyReady;
}

async function ffmpegHttpsInput(target: string) {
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
    let parsed: any;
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

export {
  USER_AGENT,
  refererFor,
  ffmpegHttpsInput,
  fetchCatalogBytes,
  fetchCatalogRange,
  fetchCatalogDocument,
};
