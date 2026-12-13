import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeDay, parseSnapshot } from '@masjid/core';
import { ClockService } from '../src/clock-service';
import { buildServer } from '../src/server';
import { SnapshotStore } from '../src/snapshot-store';
import { dataDirWithSnapshot, fakeProbe, MEDIA, SAMPLE, tempDir } from './helpers';
import { cpSync, readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { isLoopback, localOnly } from '../src/local-only';

const silent = { warn: () => {} };
const open: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

async function make(opts: { data?: string; now?: Date; probe?: Parameters<typeof fakeProbe>[0]; logger?: { stream: NodeJS.WritableStream } } = {}) {
  const data = opts.data ?? dataDirWithSnapshot();
  const screen = tempDir();
  mkdirSync(join(screen, 'assets'));
  writeFileSync(join(screen, 'index.html'), '<html>tv</html>');
  writeFileSync(join(screen, 'assets', 'a.js'), 'x');
  mkdirSync(join(data, 'media'), { recursive: true });
  const now = opts.now ?? new Date('2026-11-22T05:00:00Z');
  const store = new SnapshotStore(data, undefined, silent);
  await store.load();
  const clock = new ClockService(fakeProbe(opts.probe ?? { synced: true }), join(tempDir(), 's.json'), () => now, silent);
  await clock.tick();
  const phoneDir = tempDir();
  writeFileSync(join(phoneDir, 'index.html'), '<html>phone</html>');
  const app = buildServer({
    store,
    clock,
    screenDir: screen,
    logger: opts.logger ?? false,
    pairing: { view: () => ({ state: 'pairing', code: 'ABCD-1234' }) as never },
    phone: { dir: phoneDir, quranAudioDir: tempDir(), reciter: 'Alafasy_64kbps', portalUrl: 'http://10.80.0.1/m/', names: new Set(['10.80.0.1', 'localhost']) },
  });
  open.push(app);
  return { app, data };
}

describe('hub server', () => {
  it('serves snapshot, version, time', async () => {
    const { app } = await make();
    const snap = await app.inject('/api/snapshot');
    expect(snap.statusCode).toBe(200);
    expect(snap.json().mosque.name).toBe('Masjid Al-Ikhlas');
    expect((await app.inject('/api/version')).json()).toEqual({ version: 1 });
    expect((await app.inject('/api/time')).json()).toEqual({
      now: '2026-11-22T05:00:00.000Z',
      clock: { state: 'trusted', reason: 'ntp' },
    });
  });

  it('returns 204 when there is no snapshot', async () => {
    const { app } = await make({ data: tempDir() });
    expect((await app.inject('/api/snapshot')).statusCode).toBe(204);
    expect((await app.inject('/api/version')).json()).toEqual({ version: null });
    expect((await app.inject('/api/quiet')).json()).toEqual({ quiet: false });
  });

  it('api time reports untrusted when rtc missing and ntp off', async () => {
    const { app } = await make({ probe: { synced: false, present: false } });
    expect((await app.inject('/api/time')).json().clock).toEqual({ state: 'untrusted', reason: 'rtc-missing' });
  });

  it('serves /tv and /assets', async () => {
    const { app } = await make();
    const tv = await app.inject('/tv');
    expect(tv.statusCode).toBe(200);
    expect(tv.body).toContain('tv');
    expect((await app.inject('/assets/a.js')).statusCode).toBe(200);
  });

  it('serves media with range', async () => {
    const data = dataDirWithSnapshot();
    mkdirSync(join(data, 'media'));
    cpSync(join(MEDIA, 'demak.jpg'), join(data, 'media', 'demak.jpg'));
    const { app } = await make({ data });
    const res = await app.inject({ url: '/media/demak.jpg', headers: { range: 'bytes=0-99' } });
    expect(res.statusCode).toBe(206);
    expect(res.rawPayload.length).toBe(100);
    expect(res.headers['content-range']).toMatch(/^bytes 0-99\//);
    expect((await app.inject('/media/missing.jpg')).statusCode).toBe(404);
  });

  it('does not serve files outside the media dir', async () => {
    const { app } = await make();
    for (const url of ['/media/..%2f..%2fpackage.json', '/media/../current.json', '/media/%2e%2e/current.json']) {
      const res = await app.inject(url);
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.body).not.toContain('Masjid');
    }
  });

  it('returns 503 for /tv when the screen dir is missing', async () => {
    const data = dataDirWithSnapshot();
    const store = new SnapshotStore(data, undefined, silent);
    const clock = new ClockService(fakeProbe(), join(tempDir(), 's.json'), undefined, silent);
    const app = buildServer({ store, clock, screenDir: join(tempDir(), 'absent'), logger: false });
    open.push(app);
    expect((await app.inject('/tv')).statusCode).toBe(503);
  });

  it('api quiet true during daily quiet period', async () => {
    const snap = parseSnapshot(JSON.parse(readFileSync(SAMPLE, 'utf8')));
    const iq = computeDay(snap, '2026-11-22').iqamah.ashar;
    const during = await make({ now: new Date(iq.getTime() + 2 * 60_000) });
    expect((await during.app.inject('/api/quiet')).json()).toEqual({ quiet: true });
    const after = await make({ now: new Date(iq.getTime() + 30 * 60_000) });
    expect((await after.app.inject('/api/quiet')).json()).toEqual({ quiet: false });
  });

  it('api quiet is true while the clock is untrusted, so no nightly restart runs on it', async () => {
    const snap = parseSnapshot(JSON.parse(readFileSync(SAMPLE, 'utf8')));
    const outside = new Date(computeDay(snap, '2026-11-22').iqamah.ashar.getTime() + 30 * 60_000);
    const { app } = await make({ now: outside, probe: { synced: false, present: false } });
    expect((await app.inject('/api/quiet')).json()).toEqual({ quiet: true });
    const empty = await make({ data: tempDir(), probe: { synced: false, present: false } });
    expect((await empty.app.inject('/api/quiet')).json()).toEqual({ quiet: true });
  });

  it('isLoopback accepts only loopback addresses', () => {
    for (const a of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) expect(isLoopback(a)).toBe(true);
    for (const a of ['10.80.0.1', '192.168.1.2', '::ffff:10.80.0.5', '0.0.0.0', '', undefined]) expect(isLoopback(a)).toBe(false);
  });

  it('admin routes 404 from a non-loopback address', async () => {
    const { app } = await make();
    // inject gives the request no local address, which is not loopback.
    const r = await app.inject({ url: '/api/pairing', remoteAddress: '10.80.0.55', headers: { host: '10.80.0.1' } });
    expect(r.statusCode).toBe(404);
    expect(r.body).not.toContain('ABCD');
  });

  it('localOnly answers 404 for a connection to the hotspot address and passes loopback', () => {
    const hook = localOnly() as unknown as (req: unknown, reply: unknown, done: () => void) => void;
    for (const [local, passes] of [['10.80.0.1', false], ['192.168.1.9', false], ['::ffff:10.80.0.1', false], ['127.0.0.1', true], ['::1', true]] as const) {
      let notFound = 0;
      let next = 0;
      hook({ socket: { localAddress: local } }, { callNotFound: () => void notFound++ }, () => void next++);
      expect({ local, notFound, next }).toEqual({ local, notFound: passes ? 0 : 1, next: passes ? 1 : 0 });
    }
  });

  it('/api/pairing works from loopback', async () => {
    const { app } = await make();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const res = await fetch(`http://localhost:${(app.server.address() as { port: number }).port}/api/pairing`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ code: 'ABCD-1234' });
  });

  it('phone requests are not logged', async () => {
    const lines: string[] = [];
    const stream = new Writable({ write: (c, _e, cb) => (lines.push(String(c)), cb()) });
    const { app } = await make({ logger: { stream } });
    const from = { remoteAddress: '10.80.0.77' };
    await app.inject({ url: '/m/', headers: { host: '10.80.0.1' }, ...from });
    await app.inject({ url: '/api/snapshot', headers: { host: '10.80.0.1' }, ...from });
    await app.inject({ url: '/generate_204', headers: { host: 'connectivitycheck.gstatic.com' }, ...from });
    await app.inject({ url: '/nothing-here', headers: { host: '10.80.0.1' }, ...from });
    expect(lines.join('')).not.toContain('10.80.0.77');
    expect(lines.join('')).not.toMatch(/remoteAddress|remotePort/);
  });
});
