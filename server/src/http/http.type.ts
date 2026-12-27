export type JsonBody = Record<string, unknown> | unknown[] | string | number | boolean | null;

export type CompatHeaders = Record<string, string | string[] | undefined>;

export type CompatRequest = {
  method: string;
  url: string;
  headers: CompatHeaders;
  dmovieMediaToken?: string;
  socket: { remoteAddress: string };
  on: (event: string, listener: (...args: unknown[]) => void) => CompatRequest;
  destroy: () => void;
};

export type CompatResponse = {
  statusCode: number;
  headersSent: boolean;
  writableEnded: boolean;
  setHeader: (name: string, value: string | number) => void;
  getHeader: (name: string) => string | number | undefined;
  end: (body?: string | Buffer | Uint8Array) => void;
  write: (chunk: string | Buffer | Uint8Array) => boolean;
  destroy: () => void;
  on: (event: string, listener: (...args: unknown[]) => void) => CompatResponse;
};
