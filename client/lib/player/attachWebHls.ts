import type { AttachWebHlsHooks } from './attachWebHls.type';

export async function attachWebHls(
  _video: unknown,
  _url: string,
  _seekTo: number,
  _hooks?: AttachWebHlsHooks,
): Promise<() => void> {
  return () => {};
}

export function seekWebHls(_video: unknown, _time: number) {}
