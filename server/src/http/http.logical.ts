import type { CompatHeaders, CompatRequest, CompatResponse, JsonBody } from './http.type';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Accept, Authorization, Content-Type, Range, If-None-Match, X-Support-Admin',
  'Access-Control-Expose-Headers': 'ETag',
};

export function applyCorsHeaders(headers: Headers) {
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value);
  }
}

export function jsonResponse(status: number, body: JsonBody, cacheControl = 'no-store') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}

export function textResponse(status: number, body: string, contentType = 'text/plain; charset=utf-8') {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    },
  });
}

export function emptyResponse(status: number) {
  return new Response(null, { status });
}

function headerMap(req: Request): CompatHeaders {
  const headers: CompatHeaders = {};
  req.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return headers;
}

function toBuffer(chunk: string | Buffer | Uint8Array) {
  if (typeof chunk === 'string') return Buffer.from(chunk);
  if (Buffer.isBuffer(chunk)) return chunk;
  return Buffer.from(chunk);
}

export async function toCompat(
  req: Request,
  remoteAddress: string,
): Promise<{ req: CompatRequest; res: CompatResponse; finished: Promise<Response> }> {
  const body = Buffer.from(await req.arrayBuffer());
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  let dataDelivered = false;
  let endDelivered = false;

  const deliverBody = () => {
    if (!dataDelivered && body.length) {
      dataDelivered = true;
      for (const listener of listeners.get('data') || []) listener(body);
    } else {
      dataDelivered = true;
    }
    if (!endDelivered) {
      endDelivered = true;
      for (const listener of listeners.get('end') || []) listener();
    }
  };

  const compatReq: CompatRequest = {
    method: req.method,
    url: `${new URL(req.url).pathname}${new URL(req.url).search}`,
    headers: headerMap(req),
    socket: { remoteAddress },
    on(event, listener) {
      const list = listeners.get(event) || [];
      list.push(listener);
      listeners.set(event, list);
      if (event === 'data' && dataDelivered && body.length) listener(body);
      if (event === 'end' && endDelivered) listener();
      return compatReq;
    },
    destroy() {},
  };

  queueMicrotask(deliverBody);

  const responseHeaders = new Headers();
  let resolveFinished: (value: Response) => void = () => {};
  const finished = new Promise<Response>((resolve) => {
    resolveFinished = resolve;
  });
  const closeListeners: Array<() => void> = [];
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let started = false;
  const pending: Buffer[] = [];

  const startResponse = () => {
    if (started) return;
    started = true;
    res.headersSent = true;
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        controller = ctrl;
        for (const chunk of pending) ctrl.enqueue(chunk);
        pending.length = 0;
        if (res.writableEnded) ctrl.close();
      },
      cancel() {
        for (const listener of closeListeners) listener();
      },
    });
    resolveFinished(
      new Response(stream, {
        status: res.statusCode,
        headers: responseHeaders,
      }),
    );
  };

  const res: CompatResponse = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    setHeader(name, value) {
      responseHeaders.set(name, String(value));
    },
    getHeader(name) {
      return responseHeaders.get(name) || undefined;
    },
    write(chunk) {
      const buf = toBuffer(chunk);
      if (!started) {
        pending.push(buf);
        startResponse();
      } else if (controller) {
        controller.enqueue(buf);
      } else {
        pending.push(buf);
      }
      return true;
    },
    end(chunk) {
      if (res.writableEnded) return;
      res.writableEnded = true;
      if (chunk != null) {
        const buf = toBuffer(chunk);
        if (!started) pending.push(buf);
        else if (controller) controller.enqueue(buf);
        else pending.push(buf);
      }
      if (!started) startResponse();
      else if (controller) controller.close();
    },
    destroy() {
      if (!res.writableEnded) res.end();
      for (const listener of closeListeners) listener();
    },
    on(event, listener) {
      if (event === 'close') closeListeners.push(() => listener());
      return res;
    },
  };

  return { req: compatReq, res, finished };
}

export async function runCompat(
  request: Request,
  remoteAddress: string,
  handler: (req: CompatRequest, res: CompatResponse) => Promise<boolean> | boolean,
): Promise<Response | null> {
  const { req, res, finished } = await toCompat(request, remoteAddress);
  const handled = await handler(req, res);
  if (!handled) return null;
  if (!res.writableEnded) res.end();
  return finished;
}
