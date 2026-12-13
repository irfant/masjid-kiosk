import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { saveCredentials } from '../src/cloud/credentials';
import { PairingClient } from '../src/cloud/pairing';
import { revocationGate, startCloud } from '../src/cloud/agent';
import { SyncWorker } from '../src/cloud/sync';
import { fakeCloud, sha256, type FakeCloud } from './fake-cloud';
import { SAMPLE, tempDir } from './helpers';

const sample = JSON.parse(readFileSync(SAMPLE, 'utf8'));
const quiet = { warn: () => {}, info: () => {} };

/** A snapshot whose photos are the given files (and which has no recordings: the fake cloud lists only these files). */
function snapshotWith(version: number, files: string[], mosqueId = 'm-1') {
  const proto = sample.content.photos[0];
  return { ...sample, version, mosque: { ...sample.mosque, id: mosqueId }, content: { ...sample.content, audio: [], photos: files.map((f) => ({ ...proto, file: f })) } };
}

async function setup(opts: { local?: unknown; freeBytes?: number; now?: () => number } = {}) {
  const warnings: string[] = [];
  const log = { warn: (m: string) => warnings.push(m), info: () => {} };
  const cloud = await fakeCloud();
  const data = tempDir();
  mkdirSync(join(data, 'media'), { recursive: true });
  const creds = { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json` };
  let unauthorized = 0;
  let local: { version: number; mosqueId: string } | null = null;
  if (opts.local) {
    writeFileSync(join(data, 'current.json'), JSON.stringify(opts.local));
    const o = opts.local as { version: number; mosque: { id: string } };
    local = { version: o.version, mosqueId: o.mosque.id };
  }
  const worker = new SyncWorker({
    cloudUrl: cloud.url,
    dataDir: data,
    creds: () => creds,
    local: () => local,
    onUnauthorized: () => unauthorized++,
    intervalMs: 1e9,
    log,
    freeBytes: async () => opts.freeBytes ?? 10 * 1024 ** 3,
    ...(opts.now ? { now: opts.now } : {}),
  });
  return { cloud, data, worker, warnings, unauthorized: () => unauthorized };
}

const media = (data: string) => readdirSync(join(data, 'media')).sort();
const current = (data: string) => JSON.parse(readFileSync(join(data, 'current.json'), 'utf8'));

function publish(cloud: FakeCloud, version: number, files: Record<string, Buffer>) {
  cloud.version = version;
  cloud.files = new Map(Object.entries(files));
  cloud.snapshot = snapshotWith(version, Object.keys(files));
}

const big = (n: number, b = 1) => Buffer.alloc(n, b);

describe('sync', () => {
  it('syncs new version and swaps snapshot after all media verified', async () => {
    const { cloud, data, worker } = await setup();
    publish(cloud, 2, { 'a.jpg': big(1000, 1), 'b.jpg': big(2000, 2) });
    await worker.run();
    expect(current(data).version).toBe(2);
    expect(media(data)).toEqual(['a.jpg', 'b.jpg']);
    expect(cloud.acks).toEqual([2]);
    expect(worker.status().version).toBe(2);
    // Up to date now: no second sync call.
    cloud.calls.length = 0;
    await worker.run();
    expect(cloud.calls).toEqual([]);
  });

  it('keeps current snapshot when a media download fails', async () => {
    const old = snapshotWith(1, []);
    const { cloud, data, worker, warnings } = await setup({ local: old });
    publish(cloud, 2, { 'a.jpg': big(1000, 1), 'b.jpg': big(5000, 2) });
    cloud.dropAfter.set('b.jpg', 100);
    await worker.run();
    expect(current(data).version).toBe(1);
    expect(cloud.acks).toEqual([]);
    expect(media(data)).not.toContain('b.jpg');
    expect(warnings.some((w) => w.includes('sync failed'))).toBe(true);
  });

  it('resumes partial download with Range', async () => {
    const { cloud, data, worker } = await setup();
    const body = Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 251));
    publish(cloud, 2, { 'a.jpg': body });
    cloud.dropAfter.set('a.jpg', 1500);
    await worker.run();
    expect(existsSync(join(data, 'media', 'a.jpg'))).toBe(false);
    expect(existsSync(join(data, 'media', 'a.jpg.part'))).toBe(true);
    cloud.dropAfter.clear();
    await worker.run();
    expect(cloud.rangeHeaders.length).toBe(1);
    const start = Number(/bytes=(\d+)-/.exec(cloud.rangeHeaders[0]!)![1]);
    expect(start).toBeGreaterThan(0);
    expect(sha256(readFileSync(join(data, 'media', 'a.jpg')))).toBe(sha256(body));
    expect(existsSync(join(data, 'media', 'a.jpg.part'))).toBe(false);
    expect(current(data).version).toBe(2);
  });

  it('restarts the file when the server ignores Range', async () => {
    const { cloud, data, worker } = await setup();
    const body = Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 199));
    publish(cloud, 2, { 'a.jpg': body });
    writeFileSync(join(data, 'media', 'a.jpg.part'), body.subarray(0, 1000));
    cloud.ignoreRange = true;
    await worker.run();
    expect(sha256(readFileSync(join(data, 'media', 'a.jpg')))).toBe(sha256(body));
    expect(current(data).version).toBe(2);
  });

  it('rejects media with wrong sha256', async () => {
    const old = snapshotWith(1, []);
    const { cloud, data, worker } = await setup({ local: old });
    publish(cloud, 2, { 'a.jpg': big(1000, 1) });
    cloud.corrupt.add('a.jpg');
    await worker.run();
    expect(existsSync(join(data, 'media', 'a.jpg'))).toBe(false);
    expect(existsSync(join(data, 'media', 'a.jpg.part'))).toBe(false);
    expect(current(data).version).toBe(1);
  });

  it('401 on sync clears credentials and returns to pairing', async () => {
    const cloud = await fakeCloud();
    const data = tempDir();
    await saveCredentials(data, { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json` });
    const pairing = new PairingClient({ cloudUrl: cloud.url, dataDir: data, softwareVersion: '1', log: quiet, pollMs: 1e9 });
    await pairing.start(() => {});
    expect(pairing.view().state).toBe('paired');
    cloud.unauthorized = true;
    cloud.version = 2;
    const worker = new SyncWorker({
      cloudUrl: cloud.url,
      dataDir: data,
      creds: () => pairing.credentials(),
      local: () => null,
      onUnauthorized: () => void pairing.reset(),
      intervalMs: 1e9,
      log: quiet,
    });
    await worker.run();
    await new Promise((r) => setTimeout(r, 20));
    expect(existsSync(join(data, 'device.json'))).toBe(false);
    expect(pairing.credentials()).toBeNull();
    await pairing.step();
    expect(pairing.view().state).toBe('pending');
    pairing.stop();
  });

  it('prunes unreferenced media after swap', async () => {
    const hex = (c: string) => c.repeat(64);
    const [oldFile, stale, kept] = [`${hex('1')}.jpg`, `${hex('2')}.jpg.part`, `${hex('3')}.jpg`];
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, [oldFile]) });
    writeFileSync(join(data, 'media', oldFile), 'old');
    writeFileSync(join(data, 'media', stale), 'x');
    publish(cloud, 2, { [kept]: big(500) });
    await worker.run();
    expect(media(data)).toEqual([kept]);
  });

  it('keeps recordings and phone video variants referenced by the snapshot, and prunes them once unreferenced', async () => {
    const hex = (c: string) => c.repeat(64);
    const [photo, video, phoneCopy, recording] = [`${hex('1')}.jpg`, `${hex('2')}.mp4`, `${hex('3')}.mp4`, `${hex('4')}.mp3`];
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []) });
    const files = { [photo]: big(200), [video]: big(300), [phoneCopy]: big(250), [recording]: big(400) };
    cloud.version = 2;
    cloud.files = new Map(Object.entries(files));
    const base = snapshotWith(2, [photo]);
    const proto = base.content.photos[0];
    cloud.snapshot = {
      ...base,
      content: {
        ...base.content,
        photos: [proto, { ...proto, kind: 'video', file: video, phone: phoneCopy }],
        audio: [{ file: recording, title: { id: 'Kajian', en: '' }, speaker: '', kind: 'class', bytes: 400 }],
      },
    };
    await worker.run();
    expect(current(data).version).toBe(2);
    expect(media(data)).toEqual([photo, video, phoneCopy, recording].sort());

    // a later version without the recording drops it
    cloud.version = 3;
    cloud.files = new Map([[photo, files[photo]!]]);
    cloud.snapshot = snapshotWith(3, [photo]);
    await worker.run();
    expect(media(data)).toEqual([photo]);
  });

  it('prune deletes only synced media names (<sha256>.<ext> and .part), never other files', async () => {
    const hex = 'a'.repeat(64);
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []) });
    // What a hub run with the repository's fixtures/ as its data dir would hold.
    const handPlaced = ['demak.jpg', 'istiqlal.jpg', 'notes.txt', 'demak.jpg.part', `${hex}.jpg.bak`, `${'A'.repeat(64)}.jpg`];
    for (const f of handPlaced) writeFileSync(join(data, 'media', f), 'keep');
    writeFileSync(join(data, 'media', `${hex}.jpg`), 'unused synced file');
    writeFileSync(join(data, 'media', `${'b'.repeat(64)}.mp4.part`), 'unused partial');
    publish(cloud, 2, { [`${'c'.repeat(64)}.jpg`]: big(300) });
    await worker.run();
    expect(current(data).version).toBe(2);
    expect(media(data)).toEqual([...handPlaced, `${'c'.repeat(64)}.jpg`].sort());
  });

  it('after 3 version-file failures in a row it asks /api/device/sync directly, then counts again from 0', async () => {
    const { cloud, data, worker, warnings } = await setup();
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.versionFileStatus = 404;
    await worker.run();
    await worker.run();
    expect(cloud.calls.filter((c) => c === 'sync')).toEqual([]);
    expect(existsSync(join(data, 'current.json'))).toBe(false);
    await worker.run();
    expect(cloud.calls.filter((c) => c === 'sync')).toHaveLength(1);
    expect(current(data).version).toBe(2);
    expect(warnings.some((w) => w.includes('asking the cloud directly'))).toBe(true);
    // Counter reset by the successful direct sync: the next two failures do not call sync.
    cloud.calls.length = 0;
    publish(cloud, 3, { 'a.jpg': big(100) });
    await worker.run();
    await worker.run();
    expect(cloud.calls.filter((c) => c === 'sync')).toEqual([]);
    await worker.run();
    expect(current(data).version).toBe(3);
  });

  it('a version-file success resets the failure count', async () => {
    const { cloud, worker } = await setup();
    publish(cloud, 1, {});
    cloud.version = 1;
    cloud.versionFileStatus = 503;
    await worker.run();
    await worker.run();
    cloud.versionFileStatus = null;
    await worker.run(); // ok, version 1 is new: syncs normally
    cloud.calls.length = 0;
    cloud.versionFileStatus = 503;
    await worker.run();
    await worker.run();
    expect(cloud.calls.filter((c) => c === 'sync')).toEqual([]);
  });

  it('sync answers update device.json with a new version URL and screen', async () => {
    const cloud = await fakeCloud();
    const data = tempDir();
    mkdirSync(join(data, 'media'), { recursive: true });
    await saveCredentials(data, { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/old/key.json`, screenKey: 'main' });
    const pairing = new PairingClient({ cloudUrl: cloud.url, dataDir: data, softwareVersion: '1', log: quiet, pollMs: 1e9 });
    await pairing.start(() => {});
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.placement = { versionUrl: `${cloud.url}/v2/key.json`, screenKey: 'women' };
    const worker = new SyncWorker({
      cloudUrl: cloud.url,
      dataDir: data,
      creds: () => pairing.credentials(),
      local: () => null,
      onUnauthorized: () => {},
      onPlacement: (p) => pairing.update(p),
      intervalMs: 1e9,
      log: quiet,
    });
    // The old URL 404s three times; the direct sync hands over the new one.
    for (let i = 0; i < 3; i++) await worker.run();
    expect(current(data).version).toBe(2);
    const saved = JSON.parse(readFileSync(join(data, 'device.json'), 'utf8'));
    expect(saved).toMatchObject({ versionUrl: `${cloud.url}/v2/key.json`, screenKey: 'women', token: cloud.token });
    // From now on the new URL is polled and works.
    cloud.calls.length = 0;
    cloud.versionReads.length = 0;
    await worker.run();
    expect(cloud.versionReads).toEqual(['/v2/key.json']);
    expect(cloud.calls).toEqual([]);
    pairing.stop();
  });

  it("a proxy's 401 (not the device API's JSON) is an ordinary failure, never a revocation", async () => {
    const { cloud, data, worker, unauthorized, warnings } = await setup();
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.proxy401 = true;
    await worker.run();
    expect(unauthorized()).toBe(0);
    expect(warnings.some((w) => w.includes('sync answered 401'))).toBe(true);
    cloud.proxy401 = false;
    await worker.run();
    expect(current(data).version).toBe(2);
  });

  it('does not prune when the swap does not happen', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, ['old.jpg']) });
    writeFileSync(join(data, 'media', 'old.jpg'), 'old');
    publish(cloud, 2, { 'a.jpg': big(500) });
    cloud.corrupt.add('a.jpg');
    await worker.run();
    expect(media(data)).toEqual(['old.jpg']);
  });

  it('skips the swap and keeps old content when the disk is too full', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []), freeBytes: 50 * 1024 * 1024 });
    publish(cloud, 2, { 'a.jpg': big(1000) });
    await worker.run();
    expect(current(data).version).toBe(1);
    expect(cloud.calls.some((c) => c.startsWith('get:'))).toBe(false);
  });

  it('keeps old content when the snapshot references unlisted media', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []) });
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.snapshot = snapshotWith(2, ['a.jpg', 'missing.jpg']);
    await worker.run();
    expect(current(data).version).toBe(1);
  });

  it('runs one sync at a time', async () => {
    const { cloud, worker } = await setup();
    publish(cloud, 2, { 'a.jpg': big(100) });
    await Promise.all([worker.run(), worker.run(), worker.run()]);
    expect(cloud.calls.filter((c) => c === 'sync')).toHaveLength(1);
  });

  it('ignores a local snapshot that belongs to another mosque', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(5, [], 'someone-else') });
    publish(cloud, 1, { 'a.jpg': big(100) });
    await worker.run();
    expect(current(data).version).toBe(1);
    expect(current(data).mosque.id).toBe('m-1');
  });

  it('rejects a snapshot whose version differs from the plan', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []) });
    publish(cloud, 3, { 'a.jpg': big(100) });
    cloud.snapshot = snapshotWith(2, ['a.jpg']);
    await worker.run();
    expect(current(data).version).toBe(1);
  });

  it('rejects a snapshot of another mosque', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []) });
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.snapshot = snapshotWith(2, ['a.jpg'], 'other-mosque');
    await worker.run();
    expect(current(data).version).toBe(1);
    expect(cloud.acks).toEqual([]);
  });

  it('requires the logo to be in the plan media', async () => {
    const { cloud, data, worker } = await setup({ local: snapshotWith(1, []) });
    publish(cloud, 2, { 'a.jpg': big(100) });
    const snap = snapshotWith(2, ['a.jpg']);
    snap.mosque.logo = 'logo.png';
    cloud.snapshot = snap;
    await worker.run();
    expect(current(data).version).toBe(1);
  });

  it('finishes a missed ack on the next run without downloading again', async () => {
    const { cloud, data, worker } = await setup();
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.ackFails = true;
    await worker.run();
    expect(current(data).version).toBe(2);
    expect(cloud.acks).toEqual([]);
    cloud.ackFails = false;
    cloud.calls.length = 0;
    await worker.run();
    expect(cloud.acks).toEqual([2]);
    expect(cloud.calls).toEqual([]);
  });

  it('a 401 on ack is treated as revoked', async () => {
    const { cloud, worker, unauthorized } = await setup();
    publish(cloud, 2, { 'a.jpg': big(100) });
    cloud.ackStatus = 401;
    await worker.run();
    expect(unauthorized()).toBe(1);
  });

  it('416 discards the part and retries cleanly next time', async () => {
    const { cloud, data, worker } = await setup();
    const body = big(3000, 9);
    publish(cloud, 2, { 'a.jpg': body });
    writeFileSync(join(data, 'media', 'a.jpg.part'), body.subarray(0, 1000));
    cloud.force416 = true;
    await worker.run();
    expect(existsSync(join(data, 'media', 'a.jpg.part'))).toBe(false);
    expect(existsSync(join(data, 'current.json'))).toBe(false);
    cloud.force416 = false;
    await worker.run();
    expect(current(data).version).toBe(2);
  });

  it('discards an oversized .part and downloads again', async () => {
    const { cloud, data, worker } = await setup();
    const body = big(1000, 4);
    publish(cloud, 2, { 'a.jpg': body });
    writeFileSync(join(data, 'media', 'a.jpg.part'), big(5000, 4));
    await worker.run();
    expect(sha256(readFileSync(join(data, 'media', 'a.jpg')))).toBe(sha256(body));
    expect(cloud.rangeHeaders).toEqual([]);
  });

  it('completes a fully downloaded but unrenamed .part without fetching', async () => {
    const { cloud, data, worker } = await setup();
    const body = big(1000, 6);
    publish(cloud, 2, { 'a.jpg': body });
    writeFileSync(join(data, 'media', 'a.jpg.part'), body);
    await worker.run();
    expect(cloud.calls.some((c) => c.startsWith('get:'))).toBe(false);
    expect(existsSync(join(data, 'media', 'a.jpg'))).toBe(true);
    expect(current(data).version).toBe(2);
  });

  it('asks for a fresh plan when the first one is older than 10 minutes', async () => {
    let t = 0;
    const { cloud, data, worker } = await setup({ now: () => (t += 11 * 60_000) });
    publish(cloud, 2, { 'a.jpg': big(100) });
    await worker.run();
    expect(cloud.calls.filter((c) => c === 'sync')).toHaveLength(2);
    expect(current(data).version).toBe(2);
  });

  it('revocationGate: forgets only after two refusals in a row; an accepted call resets the count', () => {
    let revoked = 0;
    const g = revocationGate(quiet, () => revoked++);
    g.onUnauthorized();
    expect(revoked).toBe(0);
    g.onAuthorized();
    g.onUnauthorized();
    expect(revoked).toBe(0);
    g.onUnauthorized();
    expect(revoked).toBe(1);
    g.onUnauthorized(); // counting starts again
    expect(revoked).toBe(1);
  });

  it("startCloud never forgets its credentials on a proxy's 401", async () => {
    const cloud = await fakeCloud();
    const data = tempDir();
    mkdirSync(join(data, 'media'), { recursive: true });
    await saveCredentials(data, { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json` });
    cloud.proxy401 = true;
    cloud.version = 2;
    const agent = startCloud({
      cfg: { dataDir: data, snapshotFile: join(data, 'current.json'), stateFile: '', screenDir: '', port: 0, cloudUrl: cloud.url, syncIntervalS: 1, heartbeatIntervalS: 1 },
      softwareVersion: '1',
      local: () => null,
      reloadSnapshot: () => {},
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      log: quiet,
    });
    await new Promise((r) => setTimeout(r, 1300)); // several refused syncs and heartbeats
    expect(cloud.authHeaders.length).toBeGreaterThanOrEqual(3);
    expect(existsSync(join(data, 'device.json'))).toBe(true);
    expect(agent.pairing.view().state).toBe('paired');
    agent.stop();
  });

  it('startCloud stops sync and heartbeat on 401, resets pairing and keeps current.json', async () => {
    const cloud = await fakeCloud();
    const data = tempDir();
    mkdirSync(join(data, 'media'), { recursive: true });
    writeFileSync(join(data, 'current.json'), JSON.stringify(snapshotWith(1, [])));
    await saveCredentials(data, { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json` });
    cloud.unauthorized = true;
    cloud.version = 2;
    const agent = startCloud({
      cfg: { dataDir: data, snapshotFile: join(data, 'current.json'), stateFile: '', screenDir: '', port: 0, cloudUrl: cloud.url, syncIntervalS: 1, heartbeatIntervalS: 1 },
      softwareVersion: '1',
      local: () => ({ version: 1, mosqueId: 'm-1' }),
      reloadSnapshot: () => {},
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      log: quiet,
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(existsSync(join(data, 'device.json'))).toBe(false);
    expect(agent.pairing.view().state).toBe('pending');
    const seen = cloud.authHeaders.length;
    await new Promise((r) => setTimeout(r, 1300)); // longer than both intervals
    expect(cloud.authHeaders.length).toBe(seen);
    expect(current(data).version).toBe(1);
    agent.stop();
  });

  it('forwards the network settings of a sync answer', async () => {
    const { cloud, data } = await setup();
    const seen: unknown[] = [];
    const creds = { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json` };
    const worker = new SyncWorker({
      cloudUrl: cloud.url,
      dataDir: data,
      creds: () => creds,
      local: () => null,
      onUnauthorized: () => {},
      onNetwork: (n) => void seen.push(n),
      intervalMs: 1e9,
      log: quiet,
      freeBytes: async () => 10 * 1024 ** 3,
    });
    publish(cloud, 2, {});
    cloud.placement = { network: { ssid: 'Masjid', password: 'abcdefgh' } };
    await worker.run();
    expect(seen).toEqual([{ ssid: 'Masjid', password: 'abcdefgh' }]);
  });

  it('startCloud ignores an invalid network: warns without the value and writes nothing', async () => {
    const cloud = await fakeCloud();
    const data = tempDir();
    mkdirSync(join(data, 'media'), { recursive: true });
    await saveCredentials(data, { deviceId: 'dev-1', token: cloud.token, mosqueId: 'm-1', versionUrl: `${cloud.url}/v/key.json` });
    cloud.version = 1;
    cloud.placement = { network: { ssid: 'Masjid', password: 'secret-but-too-long-'.repeat(5) } };
    const warnings: string[] = [];
    const agent = startCloud({
      cfg: { dataDir: data, snapshotFile: join(data, 'current.json'), stateFile: '', screenDir: '', port: 0, cloudUrl: cloud.url, syncIntervalS: 30, heartbeatIntervalS: 60 },
      softwareVersion: '1',
      local: () => null,
      reloadSnapshot: () => {},
      clock: () => ({ state: 'trusted', reason: 'ntp' }),
      log: { warn: (m) => warnings.push(m), info: () => {} },
    });
    await new Promise((r) => setTimeout(r, 400));
    agent.stop();
    expect(warnings.some((w) => w.includes('hotspot settings'))).toBe(true);
    expect(warnings.join('\n')).not.toContain('secret-but-too-long');
    expect(existsSync(join(data, 'network.json'))).toBe(false);
  });
});
