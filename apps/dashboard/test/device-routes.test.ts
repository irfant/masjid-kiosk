import { MemoryCloudDb, MemoryObjectStore, type DeviceApiDeps } from '@masjid/cloud';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let deps: DeviceApiDeps;
vi.mock('@/lib/cloud', () => ({ getCloudDeps: () => deps }));

const { POST: pairStart } = await import('@/app/api/device/pair/start/route');
const { POST: pairStatus } = await import('@/app/api/device/pair/status/route');
const { POST: sync } = await import('@/app/api/device/sync/route');
const { POST: ack } = await import('@/app/api/device/ack/route');
const { POST: heartbeat } = await import('@/app/api/device/heartbeat/route');

let ipSeq = 0;
/** A fresh client IP per call site so per-IP buckets do not leak between tests. */
const freshIp = () => `198.51.100.${++ipSeq}`;

function post(path: string, body: unknown, opts: { ip?: string | null; token?: string; raw?: string } = {}): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.ip !== null) headers['x-forwarded-for'] = opts.ip ?? freshIp();
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  return new Request(`http://localhost:3000/api/device/${path}`, {
    method: 'POST',
    headers,
    body: opts.raw ?? JSON.stringify(body),
  });
}

beforeEach(() => {
  deps = {
    db: new MemoryCloudDb(),
    store: new MemoryObjectStore(),
    now: () => new Date('2026-11-23T03:00:00Z'),
    buckets: { public: 'masjid-public', private: 'masjid-private' },
  };
});

describe('device routes', () => {
  it('device sync route returns 401 without bearer', async () => {
    const res = await sync(post('sync', {}));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
  });

  it('ignores a token in the body: only Authorization: Bearer counts', async () => {
    const res = await heartbeat(post('heartbeat', { token: 'x'.repeat(43), health: { softwareVersion: '1' } }));
    expect(res.status).toBe(401);
  });

  it('pair start route returns a 6-char code', async () => {
    const res = await pairStart(post('pair/start', { softwareVersion: '0.2.0' }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { code: string; deviceId: string; pairingSecret: string };
    expect(body.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const status = await pairStatus(post('pair/status', { deviceId: body.deviceId, pairingSecret: body.pairingSecret }));
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ state: 'pending' });
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await pairStart(post('pair/start', null, { raw: '{"softwareVersion":' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_request' });
  });

  it('rejects bodies over 16 KB with 413', async () => {
    const res = await pairStart(post('pair/start', { softwareVersion: '1', pad: 'x'.repeat(17 * 1024) }));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'too_large' });
  });

  it('pair start allows 5 per minute per IP, then 429 rate_limited', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) expect((await pairStart(post('pair/start', { softwareVersion: '1' }, { ip }))).status).toBe(200);
    const res = await pairStart(post('pair/start', { softwareVersion: '1' }, { ip }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'rate_limited' });
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    // another IP is not affected
    expect((await pairStart(post('pair/start', { softwareVersion: '1' }))).status).toBe(200);
  });

  it('keys by the rightmost x-forwarded-for entry, so a forged leftmost entry does not get a fresh bucket', async () => {
    const proxySeen = freshIp();
    for (let i = 0; i < 5; i++) {
      const res = await pairStart(post('pair/start', { softwareVersion: '1' }, { ip: `10.9.9.${i}, ${proxySeen}` }));
      expect(res.status).toBe(200);
    }
    expect((await pairStart(post('pair/start', { softwareVersion: '1' }, { ip: `10.9.9.99, ${proxySeen}` }))).status).toBe(429);
  });

  it('without any client address uses one shared bucket with 10x the limit and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 50; i++) expect((await pairStart(post('pair/start', { softwareVersion: '1' }, { ip: null }))).status).toBe(200);
    expect((await pairStart(post('pair/start', { softwareVersion: '1' }, { ip: null }))).status).toBe(429);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('pair status allows 60 per minute per IP', async () => {
    const ip = freshIp();
    const input = { deviceId: '00000000-0000-4000-8000-000000000001', pairingSecret: 's' };
    for (let i = 0; i < 60; i++) expect((await pairStatus(post('pair/status', input, { ip }))).status).toBe(404);
    expect((await pairStatus(post('pair/status', input, { ip }))).status).toBe(429);
  });

  it('sync, ack and heartbeat allow 30 per minute per token, shared across the three routes', async () => {
    const token = 'T'.repeat(43);
    for (let i = 0; i < 10; i++) {
      expect((await sync(post('sync', {}, { token }))).status).toBe(401);
      expect((await ack(post('ack', { version: 1 }, { token }))).status).toBe(401);
      expect((await heartbeat(post('heartbeat', { health: { softwareVersion: '1' } }, { token }))).status).toBe(401);
    }
    const res = await sync(post('sync', {}, { token }));
    expect(res.status).toBe(429);
    expect((await sync(post('sync', {}, { token: 'U'.repeat(43) }))).status).toBe(401);
  });

  it('answers 500 without details when the handler throws', async () => {
    deps.db.countPendingPairings = async () => {
      throw new Error('CloudDb.countPendingPairings failed (XX000): secret detail');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await pairStart(post('pair/start', { softwareVersion: '1' }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal' });
    spy.mockRestore();
  });
});
