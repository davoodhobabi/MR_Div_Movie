import { authorizedFetch } from '../auth/http';
import { mediaCreditsUrl } from '../catalog/webProxy';

const cache = new Map<string, Promise<number | null>>();

export function fetchCreditsAt(fileUrl: string): Promise<number | null> {
  const key = fileUrl.trim();
  if (!key) return Promise.resolve(null);
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await authorizedFetch(mediaCreditsUrl(key), { signal: controller.signal });
      if (!response.ok) return null;
      const body = (await response.json()) as { creditsAt?: unknown };
      const at = typeof body.creditsAt === 'number' ? body.creditsAt : Number(body.creditsAt);
      return Number.isFinite(at) && at > 0 ? at : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();
  cache.set(key, pending);
  return pending;
}
