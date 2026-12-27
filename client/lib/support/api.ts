import { catalogApiUrl } from '../catalog/webProxy';
import { authorizedFetch } from '../auth/http';
import type { SupportMessageInput } from './api.type';

export async function sendSupportMessage(input: SupportMessageInput): Promise<boolean> {
  const response = await authorizedFetch(catalogApiUrl('/api/support'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return response.ok;
}
