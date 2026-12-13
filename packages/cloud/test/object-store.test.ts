import { describe, expect, it, vi } from 'vitest';
import { MemoryObjectStore, S3ObjectStore } from '../src/object-store';

describe('MemoryObjectStore', () => {
  it('put/head/presign round trip', async () => {
    const s = new MemoryObjectStore();
    expect(await s.head('b', 'k')).toBeNull();
    await s.put('b', 'k', 'héllo', 'text/plain', 'no-cache');
    expect(await s.head('b', 'k')).toEqual({ bytes: 6 });
    await s.put('b', 'bin', new Uint8Array([1, 2, 3]), 'application/octet-stream');
    expect(await s.head('b', 'bin')).toEqual({ bytes: 3 });
    expect(await s.presignGet('b', 'k', 900)).toContain('/b/k');
    expect(await s.presignPut('b', 'k', 'text/plain', 900)).toContain('/b/k');
    expect(await s.presignPut('b', 'k', 'text/plain', 900, { contentLength: 5 })).toContain('length=5');
    expect(await s.sha256('b', 'k')).toMatch(/^[0-9a-f]{64}$/);
    expect(await s.sha256('b', 'missing')).toBeNull();
    expect(s.publicUrl('v/k.json')).toBe('memory://public/v/k.json');
    expect(s.getText('b', 'k')).toBe('héllo');
  });
});

describe('S3ObjectStore', () => {
  const store = new S3ObjectStore({
    endpoint: 'http://127.0.0.1:54321/storage/v1/s3',
    region: 'local',
    accessKeyId: 'AKIDTEST',
    secretAccessKey: 'secret-test',
    forcePathStyle: true,
    publicBaseUrl: 'http://127.0.0.1:54321/storage/v1/object/public/masjid-public',
  });

  it('signs a GET URL for the configured endpoint', async () => {
    const u = new URL(await store.presignGet('masjid-private', 'media/abc.jpg', 900));
    expect(u.host).toBe('127.0.0.1:54321');
    expect(u.pathname).toBe('/storage/v1/s3/masjid-private/media/abc.jpg');
    expect(u.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(u.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('signs a PUT URL', async () => {
    const u = new URL(await store.presignPut('masjid-private', 'media/abc.jpg', 'image/jpeg', 900));
    expect(u.pathname).toBe('/storage/v1/s3/masjid-private/media/abc.jpg');
    expect(u.searchParams.get('X-Amz-Expires')).toBe('900');
    expect([...u.searchParams.keys()].filter((k) => k.toLowerCase().startsWith('x-amz-checksum'))).toEqual([]);
    expect(u.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type');
  });

  it('signs the declared content length into a PUT URL', async () => {
    const u = new URL(await store.presignPut('masjid-private', 'media/m/abc.jpg', 'image/jpeg', 900, { contentLength: 1234 }));
    const signed = u.searchParams.get('X-Amz-SignedHeaders') ?? '';
    expect(signed).toContain('content-length');
    expect(signed).toContain('content-type');
    // without a declared length it is not signed
    const v = new URL(await store.presignPut('masjid-private', 'k', 'image/jpeg', 900));
    expect(v.searchParams.get('X-Amz-SignedHeaders')).not.toContain('content-length');
  });

  it('GET URL has no checksum-mode param', async () => {
    const u = new URL(await store.presignGet('b', 'k', 900));
    expect([...u.searchParams.keys()].map((k) => k.toLowerCase())).not.toContain('x-amz-checksum-mode');
  });

  it('head: 404 is null, 403 and 500 throw', async () => {
    const mk = (status: number, name: string) => {
      const s = new S3ObjectStore({ endpoint: 'http://x', region: 'r', accessKeyId: 'a', secretAccessKey: 's', forcePathStyle: true, publicBaseUrl: 'http://x/pub' });
      vi.spyOn((s as any).client, 'send').mockRejectedValue(Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } }));
      return s;
    };
    expect(await mk(404, 'NotFound').head('b', 'k')).toBeNull();
    await expect(mk(403, 'Forbidden').head('b', 'k')).rejects.toThrow();
    await expect(mk(500, 'InternalError').head('b', 'k')).rejects.toThrow();
  });

  it('publicUrl is <public bucket base>/<key>, with no bucket segment added (R2 public URLs have none)', () => {
    expect(store.publicUrl('v/x.json')).toBe('http://127.0.0.1:54321/storage/v1/object/public/masjid-public/v/x.json');
    const r2 = new S3ObjectStore({
      endpoint: 'https://acc.r2.cloudflarestorage.com',
      region: 'auto',
      accessKeyId: 'a',
      secretAccessKey: 's',
      forcePathStyle: true,
      publicBaseUrl: 'https://pub-0123.r2.dev/',
    });
    expect(r2.publicUrl('v/pk.json')).toBe('https://pub-0123.r2.dev/v/pk.json');
  });
});
