import { catalogApiUrl } from '../catalog/webProxy';
import { authorizedFetch } from '../auth/http';
import type { PushRegisterInput } from './api.type';

export async function registerPushToken(input: PushRegisterInput): Promise<boolean> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/push'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function unregisterPushToken(token: string): Promise<boolean> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/push'), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
