// Runs against the real local Supabase Storage S3 API. Skipped unless S3_ENDPOINT is set
// (`corepack pnpm@9.15.0 test:int` loads apps/dashboard/.env.local).
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { S3ObjectStore } from '../src/object-store';

const env = process.env;
describe.skipIf(!env.S3_ENDPOINT)('S3ObjectStore against local Supabase', () => {
  const store = new S3ObjectStore({
    endpoint: env.S3_ENDPOINT!,
    region: env.S3_REGION ?? 'local',
    accessKeyId: env.S3_ACCESS_KEY_ID!,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
    forcePathStyle: true,
    publicBaseUrl: `${env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${env.S3_PUBLIC_BUCKET ?? 'masjid-public'}`,
  });
  const priv = env.S3_PRIVATE_BUCKET ?? 'masjid-private';
  const pub = env.S3_PUBLIC_BUCKET ?? 'masjid-public';
  const created: [string, string][] = [];
  const body = `halo ${randomUUID()}`;
  const key = `test/${randomUUID()}.txt`;

  afterAll(async () => {
    for (const [b, k] of created) await store.delete(b, k).catch(() => {});
  });

  it('presigned PUT, head and presigned GET round trip', async () => {
    created.push([priv, key]);
    const url = await store.presignPut(priv, key, 'text/plain', 900);
    const put = await fetch(url, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body });
    expect(put.status).toBe(200);
    expect(await store.head(priv, key)).toEqual({ bytes: Buffer.byteLength(body) });
    const get = await fetch(await store.presignGet(priv, key, 900));
    expect(get.status).toBe(200);
    expect(await get.text()).toBe(body);
  });

  it('rejects an upload with a different content-type', async () => {
    const k = `test/${randomUUID()}.txt`;
    created.push([priv, k]);
    const url = await store.presignPut(priv, k, 'text/plain', 900);
    const r = await fetch(url, { method: 'PUT', headers: { 'content-type': 'text/html' }, body: 'x' });
    expect(r.ok).toBe(false);
  });

  it('a PUT larger than the signed content length is refused', async () => {
    const k = `test/${randomUUID()}.txt`;
    created.push([priv, k]);
    const url = await store.presignPut(priv, k, 'text/plain', 900, { contentLength: 3 });
    expect((await fetch(url, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'toolong' })).ok).toBe(false);
    expect(await store.head(priv, k)).toBeNull();
    expect((await fetch(url, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: 'abc' })).status).toBe(200);
  });

  it('sha256 hashes the stored bytes; a missing object is null', async () => {
    const k = `test/${randomUUID()}.txt`;
    created.push([priv, k]);
    await store.put(priv, k, 'abc', 'text/plain');
    expect(await store.sha256(priv, k)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await store.sha256(priv, `test/${randomUUID()}.txt`)).toBeNull();
  });

  it('head of a missing object is null', async () => {
    expect(await store.head(priv, `test/${randomUUID()}.txt`)).toBeNull();
  });

  it('publicUrl of an object in the public bucket is fetchable anonymously', async () => {
    const k = `test/${randomUUID()}.json`;
    created.push([pub, k]);
    await store.put(pub, k, '{"version":1}', 'application/json', 'no-cache');
    const r = await fetch(store.publicUrl(k));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('{"version":1}');
  });
});
