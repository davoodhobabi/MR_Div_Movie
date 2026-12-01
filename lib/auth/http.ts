import { ensureFreshAccess, refreshAccess } from './session';
import { getAccessToken } from './memory';

export async function authorizedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  await ensureFreshAccess();
  const headers = new Headers(init.headers);
  const access = getAccessToken();
  if (access) headers.set('Authorization', `Bearer ${access}`);
  let response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    const refreshed = await refreshAccess();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${getAccessToken()}`);
      response = await fetch(url, { ...init, headers });
    }
  }
  return response;
}
