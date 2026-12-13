import { describe, expect, it } from 'vitest';
import { Heartbeat, readCpuTempC, readMemAvailableMB } from '../src/cloud/heartbeat';
import { fakeCloud } from './fake-cloud';
import { tempDir } from './helpers';

describe('heartbeat', () => {
  it('heartbeat posts health', async () => {
    const cloud = await fakeCloud();
    const at = new Date('2026-11-22T05:00:00Z');
    const hb = new Heartbeat({
      cloudUrl: cloud.url,
      dataDir: tempDir(),
      softwareVersion: '1.2.3',
      creds: () => ({ deviceId: 'd', token: cloud.token, mosqueId: 'm', versionUrl: '' }),
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      lastSync: () => ({ at, version: 4 }),
      onUnauthorized: () => {},
      intervalMs: 1e9,
      log: { warn: () => {} },
    });
    await hb.beat();
    expect(cloud.heartbeats).toHaveLength(1);
    const h = cloud.heartbeats[0].health;
    expect(h).toMatchObject({
      softwareVersion: '1.2.3',
      clock: { state: 'trusted', reason: 'ntp' },
      lastSyncAt: at.toISOString(),
      lastVersion: 4,
    });
    expect(h.freeDiskMB).toBeGreaterThan(0);
    expect(h.cpuTempC === null || typeof h.cpuTempC === 'number').toBe(true);
    expect(cloud.authHeaders[0]).toBe(`Bearer ${cloud.token}`);
  });

  it('401 on heartbeat calls onUnauthorized', async () => {
    const cloud = await fakeCloud();
    cloud.unauthorized = true;
    let called = 0;
    const hb = new Heartbeat({
      cloudUrl: cloud.url,
      dataDir: tempDir(),
      softwareVersion: '1',
      creds: () => ({ deviceId: 'd', token: 'x', mosqueId: 'm', versionUrl: '' }),
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      lastSync: () => ({ at: null, version: null }),
      onUnauthorized: () => called++,
      intervalMs: 1e9,
      log: { warn: () => {} },
    });
    await hb.beat();
    expect(called).toBe(1);
  });

  it('a 401 that is not the device API\'s JSON is not a revocation; an accepted beat reports placement', async () => {
    const cloud = await fakeCloud();
    const calls = { unauthorized: 0, authorized: 0, placements: [] as unknown[] };
    const hb = new Heartbeat({
      cloudUrl: cloud.url,
      dataDir: tempDir(),
      softwareVersion: '1',
      creds: () => ({ deviceId: 'd', token: cloud.token, mosqueId: 'm', versionUrl: '' }),
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      lastSync: () => ({ at: null, version: null }),
      onUnauthorized: () => calls.unauthorized++,
      onAuthorized: () => calls.authorized++,
      onPlacement: (p) => void calls.placements.push(p),
      intervalMs: 1e9,
      log: { warn: () => {} },
    });
    cloud.proxy401 = true;
    await hb.beat();
    expect(calls).toMatchObject({ unauthorized: 0, authorized: 0 });
    cloud.proxy401 = false;
    cloud.placement = { versionUrl: 'https://pub.example.r2.dev/v/k.json', screenKey: 'women' };
    await hb.beat();
    expect(calls.authorized).toBe(1);
    expect(calls.placements).toEqual([{ versionUrl: 'https://pub.example.r2.dev/v/k.json', screenKey: 'women' }]);
  });

  it('gives nulls when /proc and /sys are unavailable', async () => {
    expect(await readCpuTempC('/nonexistent/x')).toBeNull();
    expect(await readMemAvailableMB('/nonexistent/x')).toBeUndefined();
  });

  it('sends the phone count and hands the answer\'s network settings on', async () => {
    const bodies: unknown[] = [];
    const networks: unknown[] = [];
    const answer = { ok: true, network: { ssid: 'Masjid', password: null } };
    const hb = new Heartbeat({
      cloudUrl: 'http://cloud.test',
      dataDir: tempDir(),
      softwareVersion: '1',
      creds: () => ({ deviceId: 'd', token: 'x', mosqueId: 'm', versionUrl: '' }),
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      lastSync: () => ({ at: null, version: null }),
      onUnauthorized: () => {},
      onNetwork: (n) => void networks.push(n),
      phones: async () => 7,
      intervalMs: 1e9,
      log: { warn: () => {} },
      fetch: (async (_u: unknown, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify(answer), { status: 200 });
      }) as typeof fetch,
    });
    await hb.beat();
    expect(bodies[0]).toMatchObject({ health: { phones: 7 } });
    expect(networks).toEqual([answer.network]);
  });
});
