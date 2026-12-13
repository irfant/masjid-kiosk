import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildServer } from '../src/server';
import { PairingClient } from '../src/cloud/pairing';
import { loadCredentials, saveCredentials } from '../src/cloud/credentials';
import { ClockService } from '../src/clock-service';
import { SnapshotStore } from '../src/snapshot-store';
import { fakeCloud } from './fake-cloud';
import { fakeProbe, tempDir } from './helpers';

const silent = { warn: () => {}, info: () => {} };
const make = (cloudUrl: string, dataDir: string, log: any = silent) =>
  new PairingClient({ cloudUrl, dataDir, softwareVersion: '1.2.3', log, pollMs: 10 });

describe('pairing', () => {
  it('pairs and saves credentials with 0600', async () => {
    const cloud = await fakeCloud();
    const dir = tempDir();
    const p = make(cloud.url, dir);
    expect(p.view().state).toBe('unpaired');
    await p.step();
    expect(p.view()).toMatchObject({ state: 'pending', code: 'ABC234' });
    await p.step();
    expect(p.view().state).toBe('pending');

    cloud.pair.state = 'paired';
    let got: unknown;
    p['onPaired'] = (c) => (got = c);
    await p.step();
    // The screen chosen in the dashboard comes along; the TV page shows it (GET /api/pairing).
    expect(p.view()).toEqual({ state: 'paired', screen: 'women' });
    expect(got).toMatchObject({ deviceId: 'dev-1', mosqueId: 'm-1', screenKey: 'women' });
    const file = join(dir, 'device.json');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      deviceId: 'dev-1',
      token: cloud.token,
      mosqueId: 'm-1',
      versionUrl: `${cloud.url}/v/key.json`,
      screenKey: 'women',
    });
    expect(await loadCredentials(dir)).toMatchObject({ screenKey: 'women' });
  });

  it('paired without a screen: no screen in the view (the TV shows main); old device.json files load', async () => {
    const cloud = await fakeCloud();
    cloud.pairScreenKey = null;
    const dir = tempDir();
    const p = make(cloud.url, dir);
    await p.step();
    cloud.pair.state = 'paired';
    p['onPaired'] = () => {};
    await p.step();
    expect(p.view()).toEqual({ state: 'paired' });
    // A device.json written before screen keys existed still loads, as "no screen".
    writeFileSync(join(dir, 'device.json'), JSON.stringify({ deviceId: 'd', token: 't', mosqueId: 'm', versionUrl: 'http://x/v.json' }));
    expect(await loadCredentials(dir)).toMatchObject({ screenKey: null });
    // A malformed screen key is never trusted.
    writeFileSync(join(dir, 'device.json'), JSON.stringify({ deviceId: 'd', token: 't', mosqueId: 'm', versionUrl: 'http://x/v.json', screenKey: '../x' }));
    expect(await loadCredentials(dir)).toMatchObject({ screenKey: null });
  });

  it('update() saves a changed version URL or screen to device.json and ignores bad values', async () => {
    const cloud = await fakeCloud();
    const dir = tempDir();
    await saveCredentials(dir, { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json`, screenKey: 'main' });
    const p = make(cloud.url, dir);
    await p.start(() => {});
    const onDisk = () => JSON.parse(readFileSync(join(dir, 'device.json'), 'utf8'));

    await p.update({ versionUrl: `${cloud.url}/v2/key.json`, screenKey: 'women' });
    expect(p.credentials()).toMatchObject({ versionUrl: `${cloud.url}/v2/key.json`, screenKey: 'women' });
    expect(onDisk()).toMatchObject({ versionUrl: `${cloud.url}/v2/key.json`, screenKey: 'women', token: cloud.token });
    expect(statSync(join(dir, 'device.json')).mode & 0o777).toBe(0o600);
    expect(p.view()).toEqual({ state: 'paired', screen: 'women' });

    await p.update({ versionUrl: 'javascript:alert(1)', screenKey: 'Bad Key!' });
    await p.update({ versionUrl: 42, screenKey: 7 });
    expect(onDisk()).toMatchObject({ versionUrl: `${cloud.url}/v2/key.json`, screenKey: 'women' });

    await p.update({ screenKey: null });
    expect(onDisk().screenKey).toBeNull();
    expect(p.view()).toEqual({ state: 'paired' });
    p.stop();
  });

  it('restarts pairing when code expires', async () => {
    const cloud = await fakeCloud();
    const p = make(cloud.url, tempDir());
    await p.step();
    expect(cloud.pair.codes).toBe(1);
    cloud.pair.state = 'expired';
    await p.step(); // status says expired -> a new code is issued in the same step
    expect(cloud.pair.codes).toBe(2);
    expect(p.view().state).toBe('pending');
  });

  it('starts again when paired arrives without a token, and never logs secrets', async () => {
    const cloud = await fakeCloud();
    const logs: string[] = [];
    const log = { warn: (m: string) => logs.push(m), info: (m: string) => logs.push(m) };
    const p = make(cloud.url, tempDir(), log);
    await p.step();
    cloud.pair.state = 'paired';
    cloud.pair.tokenOnce = false;
    await p.step();
    expect(p.view().state).toBe('unpaired');
    await p.step();
    expect(cloud.pair.codes).toBe(2);
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) {
      expect(l).not.toContain('ABC234');
      expect(l).not.toContain('secret-1');
      expect(l).not.toContain(cloud.token);
    }
  });

  it('reports offline when the cloud cannot be reached', async () => {
    const p = make('http://127.0.0.1:1', tempDir());
    await p.step();
    expect(p.view().state).toBe('offline');
  });

  it('serves GET /api/pairing only when cloud is on', async () => {
    const cloud = await fakeCloud();
    const data = tempDir();
    const store = new SnapshotStore(data, undefined, silent);
    const clock = new ClockService(fakeProbe({ synced: true }), join(tempDir(), 's.json'), undefined, silent);
    const p = make(cloud.url, data);
    await p.step();
    const on = buildServer({ store, clock, screenDir: data, logger: false, pairing: p });
    // /api/pairing answers only on a loopback connection, so ask over a real one.
    await on.listen({ port: 0, host: '127.0.0.1' });
    const r = await fetch(`http://127.0.0.1:${(on.server.address() as { port: number }).port}/api/pairing`);
    expect(await r.json()).toMatchObject({ state: 'pending', code: 'ABC234' });
    const off = buildServer({ store, clock, screenDir: data, logger: false });
    expect((await off.inject('/api/pairing')).statusCode).toBe(404);
    await on.close();
    await off.close();
  });

  it('keeps pending with the same code when a status poll fails', async () => {
    const cloud = await fakeCloud();
    const p = make(cloud.url, tempDir());
    await p.step();
    const before = p.view();
    expect(before.state).toBe('pending');
    cloud.failAll = { status: 503, retryAfter: 120 };
    await p.step();
    expect(p.view()).toEqual(before);
    expect(p.nextDelay()).toBe(120_000);
  });

  it('backs off exponentially up to 60 s on network errors', async () => {
    const p = new PairingClient({ cloudUrl: 'http://127.0.0.1:1', dataDir: tempDir(), softwareVersion: '1', log: silent });
    for (let i = 0; i < 12; i++) await p.step();
    expect(p.nextDelay()).toBe(60_000);
  });
});
