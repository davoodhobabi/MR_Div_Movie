import { catalogApiUrl } from '../catalog/webProxy';
import { authorizedFetch } from '../auth/http';
import type { InboxItem, InboxPayload } from './inbox.type';

function asItem(value: unknown): InboxItem | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<InboxItem>;
  const id = Number(row.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  if (typeof row.title !== 'string' || typeof row.body !== 'string') return null;
  return {
    id,
    title: row.title,
    body: row.body,
    createdAt: Number(row.createdAt) || 0,
    read: Boolean(row.read),
  };
}

export async function fetchInboxUnread(): Promise<number> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/notifications/unread'));
    if (!response.ok) return 0;
    const body = (await response.json().catch(() => null)) as { unread?: unknown } | null;
    const unread = Number(body?.unread);
    return Number.isFinite(unread) && unread > 0 ? unread : 0;
  } catch {
    return 0;
  }
}

export async function fetchInbox(): Promise<InboxPayload | null> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/notifications'));
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as { unread?: unknown; items?: unknown } | null;
    if (!body || !Array.isArray(body.items)) return null;
    const items = body.items.map(asItem).filter((item): item is InboxItem => item != null);
    const unread = Number(body.unread);
    return {
      unread: Number.isFinite(unread) ? unread : items.filter((item) => !item.read).length,
      items,
    };
  } catch {
    return null;
  }
}

export async function markInboxRead(): Promise<boolean> {
  try {
    const response = await authorizedFetch(catalogApiUrl('/api/notifications/read'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return response.ok;
  } catch {
    return false;
  }
}
