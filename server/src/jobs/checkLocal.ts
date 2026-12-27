import { loadEnv } from '../env.logical.ts';
import { migrateSchema, readMigrateStatus } from '../db/migrate.logical.ts';
import { closeMysql } from '../db/mysql.logical.ts';

loadEnv();

const origin = (process.env.CHECK_ORIGIN || 'http://127.0.0.1:3000').replace(/\/$/, '');

type CheckResult = {
  name: string;
  ok: boolean;
  detail: string;
};

async function readJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, body, headers: response.headers };
}

function asRecord(value: unknown) {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

async function main() {
  const results: CheckResult[] = [];
  await migrateSchema();
  const schema = await readMigrateStatus();
  results.push({
    name: 'migrate',
    ok: schema.ok,
    detail: schema.ok ? `${schema.tables.length} tables` : `missing ${schema.missing.join(',')}`,
  });

  const health = await readJson(`${origin}/health`);
  const healthBody = asRecord(health.body);
  results.push({
    name: 'health',
    ok: health.status === 200 && healthBody.ok === true,
    detail: JSON.stringify(health.body),
  });

  const email = `check-${Date.now()}@example.com`;
  const registered = await readJson(`${origin}/api/v2/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'testpass12' }),
  });
  const tokens = asRecord(registered.body);
  const access = String(tokens.accessToken || '');
  const media = String(tokens.mediaToken || '');
  results.push({
    name: 'register',
    ok: registered.status >= 200 && registered.status < 300 && access.length > 10 && media.length > 10,
    detail: `status ${registered.status}`,
  });

  const version = await readJson(`${origin}/api/v2/catalog/version`, {
    headers: { Authorization: `Bearer ${access}` },
  });
  const versionBody = asRecord(version.body);
  results.push({
    name: 'catalog-version',
    ok: version.status === 200 && Number(versionBody.count) > 0,
    detail: JSON.stringify(version.body),
  });

  const page = await readJson(`${origin}/api/v2/catalog/page?offset=0&limit=2`, {
    headers: { Authorization: `Bearer ${access}` },
  });
  const pageBody = asRecord(page.body);
  const items = Array.isArray(pageBody.items) ? pageBody.items : [];
  results.push({
    name: 'catalog-page',
    ok: page.status === 200 && items.length > 0,
    detail: `status ${page.status} items ${items.length}`,
  });

  const title = await readJson(`${origin}/api/v2/catalog/title/tt0111161`, {
    headers: { Authorization: `Bearer ${access}` },
  });
  results.push({
    name: 'catalog-title',
    ok: title.status === 200,
    detail: `status ${title.status}`,
  });

  const poster = await fetch(
    `${origin}/api/v2/poster-image?id=tt0111161&mt=${encodeURIComponent(media)}`,
  );
  results.push({
    name: 'poster',
    ok: poster.status === 200 && (poster.headers.get('content-type') || '').includes('image'),
    detail: `status ${poster.status} type ${poster.headers.get('content-type') || ''}`,
  });

  for (const result of results) {
    console.log(`${result.ok ? 'ok' : 'fail'} ${result.name} ${result.detail}`);
  }
  if (results.some((result) => !result.ok)) process.exit(1);
}

try {
  await main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
} finally {
  await closeMysql();
}
