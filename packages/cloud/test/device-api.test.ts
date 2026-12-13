import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSsid, MemoryCloudDb, resolveNetwork } from '../src/cloud-db';
import {
  claimPairing,
  deviceAck,
  deviceHeartbeat,
  deviceSync,
  pairStart,
  pairStatus,
  revokeDevice,
  type DeviceApiDeps,
} from '../src/device-api';
import { MemoryObjectStore } from '../src/object-store';
import { publishMosque } from '../src/publish';
import { hashToken } from '../src/tokens';
import { mediaFile, photo, sampleContent } from './fixtures';

const M = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const OWNER = 'a1a1a1a1-0000-4000-8000-000000000001';
const T0 = new Date('2026-11-23T03:00:00Z');
const MIN = 60_000;
const buckets = { public: 'masjid-public', private: 'masjid-private' };

let db: MemoryCloudDb;
let store: MemoryObjectStore;
let clock: Date;
let deps: DeviceApiDeps;

beforeEach(() => {
  db = new MemoryCloudDb();
  store = new MemoryObjectStore();
  clock = T0;
  deps = { db, store, now: () => clock, buckets };
  db.addMosque(sampleContent(M), 'pk-a');
  db.addMosque(sampleContent(OTHER), 'pk-b');
});

type Body = Record<string, unknown>;

async function start() {
  const r = await pairStart(deps, { softwareVersion: '1.0.0' });
  expect(r.status).toBe(200);
  return r.body as { deviceId: string; pairingSecret: string; code: string; expiresAt: string };
}

/** start → claim → status; returns the device token. */
async function pair(mosqueId = M, screenKey = 'main') {
  const s = await start();
  const c = await claimPairing(deps, { code: s.code, mosqueId, screenKey, actorUserId: OWNER });
  expect(c.status).toBe(200);
  const st = await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret });
  return { ...s, token: (st.body as Body).token as string };
}

describe('pairing', () => {
  it('pairStart returns a 6-character code that expires in 15 minutes and a secret', async () => {
    const s = await start();
    expect(s.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(s.expiresAt).toBe(new Date(T0.getTime() + 15 * MIN).toISOString());
    expect(s.pairingSecret.length).toBeGreaterThanOrEqual(43);
    expect(s.deviceId).toMatch(/^[0-9a-f-]{36}$/);
    // Only the hash of the secret is stored.
    const p = await db.getPairingByDevice(s.deviceId);
    expect(p!.secret_hash).toBe(hashToken(s.pairingSecret));
    expect(JSON.stringify([...db.pairings.values()])).not.toContain(s.pairingSecret);
  });

  it('pairStart rejects a bad request', async () => {
    expect(await pairStart(deps, {})).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(await pairStart(deps, { softwareVersion: 'x'.repeat(200) })).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(await pairStart(deps, null)).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  it('pairing flow: start → claim → status returns token once → second status has no token', async () => {
    const s = await start();
    expect(await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })).toEqual({
      status: 200,
      body: { state: 'pending' },
    });

    clock = new Date(T0.getTime() + 2 * MIN);
    const c = await claimPairing(deps, { code: s.code.toLowerCase().replace(/^(...)/, '$1 '), mosqueId: M, screenKey: 'women', actorUserId: OWNER });
    expect(c).toEqual({ status: 200, body: { deviceId: s.deviceId } });

    const first = await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret });
    expect(first.status).toBe(200);
    const b = first.body as Body;
    expect(b.state).toBe('paired');
    expect(b.mosqueId).toBe(M);
    expect(b.versionUrl).toBe(store.publicUrl('v/pk-a.json'));
    // The screen chosen at the claim reaches the hub (it shows that screen's announcements).
    expect(b.screenKey).toBe('women');
    expect(typeof b.token).toBe('string');
    expect((b.token as string).length).toBe(43);

    // The token is stored only as its hash on the device, and no longer in the pairing.
    const device = db.devices.get(s.deviceId)!;
    expect(device.token_hash).toBe(hashToken(b.token as string));
    expect(device.screen_id).toBe(await db.screenIdByKey(M, 'women'));
    expect(JSON.stringify([...db.pairings.values(), ...db.devices.values()])).not.toContain(b.token as string);

    expect(await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })).toEqual({
      status: 200,
      body: { state: 'paired' },
    });
  });

  it('token handed over once, even to concurrent status calls', async () => {
    const s = await start();
    await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER });
    const rs = await Promise.all([1, 2, 3].map(() => pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })));
    expect(rs.filter((r) => typeof (r.body as Body).token === 'string')).toHaveLength(1);
  });

  it('expired code cannot be claimed', async () => {
    const s = await start();
    clock = new Date(T0.getTime() + 16 * MIN);
    expect(await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER })).toEqual({
      status: 410,
      body: { error: 'expired' },
    });
    expect(await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })).toEqual({
      status: 200,
      body: { state: 'expired' },
    });
    expect(db.devices.get(s.deviceId)!.mosque_id).toBeNull();
  });

  it('claimed code cannot be claimed twice', async () => {
    const s = await start();
    expect((await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER })).status).toBe(200);
    expect(await claimPairing(deps, { code: s.code, mosqueId: OTHER, screenKey: 'main', actorUserId: OWNER })).toEqual({
      status: 409,
      body: { error: 'already_claimed' },
    });
    expect(db.devices.get(s.deviceId)!.mosque_id).toBe(M);
  });

  it('unknown code is 404; malformed claim or unknown screen is 400', async () => {
    const s = await start();
    const unknown = s.code === 'ABCDEF' ? 'ABCDEG' : 'ABCDEF';
    expect(await claimPairing(deps, { code: unknown, mosqueId: M, screenKey: 'main', actorUserId: OWNER })).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect((await claimPairing(deps, { code: 'AB', mosqueId: M, screenKey: 'main', actorUserId: OWNER })).status).toBe(400);
    expect((await claimPairing(deps, { code: s.code, mosqueId: 'not-a-uuid', screenKey: 'main', actorUserId: OWNER })).status).toBe(400);
    expect(await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'nope', actorUserId: OWNER })).toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
    // None of these consumed the code.
    expect((await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER })).status).toBe(200);
  });

  it('wrong pairing secret gets 404', async () => {
    const s = await start();
    await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER });
    const other = await start();
    expect(await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: other.pairingSecret })).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect(await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: '' })).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(await pairStatus(deps, { deviceId: '00000000-0000-4000-8000-00000000dead', pairingSecret: s.pairingSecret })).toEqual({
      status: 404,
      body: { error: 'not_found' },
    });
    expect((await pairStatus(deps, { deviceId: 'nope', pairingSecret: s.pairingSecret })).status).toBe(400);
    // The wrong guesses did not use up the token.
    const ok = await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret });
    expect(typeof (ok.body as Body).token).toBe('string');
  });
});

describe('abuse limits', () => {
  it('claim attempts are rate limited per mosque (429), other mosques unaffected', async () => {
    const s = await start();
    const wrong = s.code === 'ABCDEF' ? 'ABCDEG' : 'ABCDEF';
    for (let i = 0; i < 10; i++) {
      expect((await claimPairing(deps, { code: wrong, mosqueId: OTHER, screenKey: 'main', actorUserId: OWNER })).status).toBe(404);
    }
    expect(await claimPairing(deps, { code: s.code, mosqueId: OTHER, screenKey: 'main', actorUserId: OWNER })).toEqual({
      status: 429,
      body: { error: 'rate_limited' },
    });
    // The code was not used up by the refused attempt: the right mosque can still claim it.
    expect(await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER })).toEqual({
      status: 200,
      body: { deviceId: s.deviceId },
    });
    clock = new Date(T0.getTime() + 16 * MIN);
    const s2 = await start();
    expect((await claimPairing(deps, { code: s2.code, mosqueId: OTHER, screenKey: 'main', actorUserId: OWNER })).status).toBe(200);
  });

  it('pairStart answers 503 busy when 1000 codes are pending, and recovers when they expire', async () => {
    for (let i = 0; i < 1000; i++) expect((await pairStart(deps, { softwareVersion: '1' })).status).toBe(200);
    expect(await pairStart(deps, { softwareVersion: '1' })).toEqual({ status: 503, body: { error: 'busy' } });
    clock = new Date(T0.getTime() + 16 * MIN);
    expect((await pairStart(deps, { softwareVersion: '1' })).status).toBe(200);
  });

  it('a token not collected within 15 minutes of the claim is never handed over', async () => {
    const s = await start();
    await claimPairing(deps, { code: s.code, mosqueId: M, screenKey: 'main', actorUserId: OWNER });
    clock = new Date(T0.getTime() + 16 * MIN);
    expect(await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })).toEqual({
      status: 200,
      body: { state: 'paired' },
    });
    expect((await db.getPairingByDevice(s.deviceId))!.token_once).toBeNull();
  });

  it('versions beyond a Postgres integer are a 400, not a 500', async () => {
    const { token } = await pair();
    expect((await deviceAck(deps, { token, version: 2147483647 })).status).toBe(200);
    expect(await deviceAck(deps, { token, version: 2147483648 })).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(await deviceHeartbeat(deps, { token, health: { softwareVersion: '1', lastVersion: 2 ** 31 } })).toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
  });
});

describe('device calls', () => {
  it('sync returns signed urls for snapshot and every media file', async () => {
    const photos = [photo(M, 'p1', 0), photo(null, 'p2', 1)];
    db.contents.get(M)!.media = photos.map((p) => p.row);
    for (const p of photos) await store.put(buckets.private, `media/${p.row.mosque_id ?? 'platform'}/${p.row.sha256}.jpg`, p.body, 'image/jpeg');
    expect(await publishMosque(deps, M, OWNER)).toEqual({ ok: true, version: 1 });

    const { token } = await pair();
    const r = await deviceSync(deps, { token });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      version: 1,
      snapshotUrl: await store.presignGet(buckets.private, `snapshots/${M}/1.json`, 900),
      media: photos.map((p) => ({
        file: `${p.row.sha256}.jpg`,
        sha256: p.row.sha256,
        bytes: p.row.bytes,
        url: `memory://${buckets.private}/media/${p.row.mosque_id ?? 'platform'}/${p.row.sha256}.jpg?method=GET&expires=900`,
      })),
      versionUrl: store.publicUrl('v/pk-a.json'),
      screenKey: 'main',
      network: { ssid: 'Masjid Al-Ikhlas – Info', password: null },
    });
  });

  it('sync and heartbeat answers carry the current version-file URL and screen, so hubs follow changes', async () => {
    await publishMosque(deps, M, OWNER);
    const { token, deviceId } = await pair(M, 'main');
    const beat = () => deviceHeartbeat(deps, { token, health: { softwareVersion: '1' } });
    expect(await beat()).toEqual({ status: 200, body: { ok: true, versionUrl: 'memory://public/v/pk-a.json', screenKey: 'main', network: { ssid: 'Masjid Al-Ikhlas – Info', password: null } } });

    // The owner moves the device to another screen, and the public key (hence the URL) changes.
    db.devices.get(deviceId)!.screen_id = await db.screenIdByKey(M, 'women');
    db.publicKeys.set(M, 'pk-a2');
    expect((await deviceSync(deps, { token })).body).toMatchObject({ versionUrl: 'memory://public/v/pk-a2.json', screenKey: 'women' });
    expect((await beat()).body).toMatchObject({ ok: true, versionUrl: 'memory://public/v/pk-a2.json', screenKey: 'women' });

    // No screen chosen: null, and the hub falls back to `main`.
    db.devices.get(deviceId)!.screen_id = null;
    expect((await beat()).body).toMatchObject({ screenKey: null });
  });

  it('deviceSync returns network with default ssid', async () => {
    await publishMosque(deps, M, OWNER);
    const { token } = await pair();
    expect((await deviceSync(deps, { token })).body).toMatchObject({ network: { ssid: 'Masjid Al-Ikhlas – Info', password: null } });
    // The owner chose a name and a password: both reach the hub on sync and heartbeat.
    db.networks.set(M, { ssid: 'Al-Ikhlas Jamaah', password: 'wifi-jamaah-2026' });
    const want = { network: { ssid: 'Al-Ikhlas Jamaah', password: 'wifi-jamaah-2026' } };
    expect((await deviceSync(deps, { token })).body).toMatchObject(want);
    expect((await deviceHeartbeat(deps, { token, health: { softwareVersion: '1' } })).body).toMatchObject(want);
    // another mosque's settings are never mixed in
    expect(await db.mosqueNetwork(OTHER)).toEqual({ ssid: 'Masjid Al-Ikhlas – Info', password: null });
  });

  it('default ssid follows the naming rule and is trimmed to 32 bytes without splitting a character', () => {
    expect(defaultSsid('Masjid Al-Ikhlas')).toBe('Masjid Al-Ikhlas – Info');
    expect(defaultSsid('Masjid Nurul Huda')).toBe('Masjid Nurul Huda – Info'); // 17 + 9 = 26 bytes
    expect(defaultSsid('Al-Falah')).toBe('Masjid Al-Falah – Info');
    expect(defaultSsid('surau Al-Amin')).toBe('surau Al-Amin – Info');
    expect(defaultSsid('Langgar Tua')).toBe('Langgar Tua – Info');
    // too long for the suffix: the base alone, cut to 32 bytes, no trailing space
    expect(defaultSsid('Masjid Raya Baiturrahman Banda Aceh')).toBe('Masjid Raya Baiturrahman Banda A');
    expect(defaultSsid('Masjid Raya Baiturrahman Banda Ac')).toBe('Masjid Raya Baiturrahman Banda A');
    expect(defaultSsid('Masjid Agung Al-Munawwarah Utama Ba')).toBe('Masjid Agung Al-Munawwarah Utama');
    for (const name of ['Masjid Raya Baiturrahman Banda Aceh', 'Nurul Iman Ḥasanāt Üçüncü Köyü Camii', '漢字漢字漢字漢字漢字漢字漢字漢字', 'Masjid Ḥasanāt Üçüncü Köyü Camii X']) {
      const ssid = defaultSsid(name);
      expect(Buffer.byteLength(ssid)).toBeLessThanOrEqual(32);
      expect(ssid).not.toContain('\uFFFD');
      expect(ssid).toBe(ssid.trimEnd());
    }
    // 'Masjid ' + 25 chars = 32 bytes exactly: it fits without the suffix, which does not
    expect(defaultSsid('A'.repeat(25))).toBe(`Masjid ${'A'.repeat(25)}`);
    // a 3-byte character straddling byte 32 is dropped whole
    expect(defaultSsid(`${'A'.repeat(24)}漢字`)).toBe(`Masjid ${'A'.repeat(24)}`);
    // an invalid stored name falls back to the default
    expect(resolveNetwork('Al-Ikhlas', { ssid: 'x'.repeat(40), password: '' })).toEqual({ ssid: 'Masjid Al-Ikhlas – Info', password: null });
  });

  it('heartbeat keeps the phone count and rejects a bad one', async () => {
    const { token, deviceId } = await pair();
    expect((await deviceHeartbeat(deps, { token, health: { softwareVersion: '1', phones: 7 } })).status).toBe(200);
    expect(db.devices.get(deviceId)!.health).toMatchObject({ phones: 7 });
    expect((await deviceHeartbeat(deps, { token, health: { softwareVersion: '1', phones: null } })).status).toBe(200);
    expect((await deviceHeartbeat(deps, { token, health: { softwareVersion: '1', phones: -1 } })).status).toBe(400);
    expect((await deviceHeartbeat(deps, { token, health: { softwareVersion: '1', phones: 1.5 } })).status).toBe(400);
  });

  it('sync lists recordings and phone variants among the media', async () => {
    const clip = mediaFile(M, 'clip', 'video');
    const phone = mediaFile(M, 'clip-phone', 'video', { in_rotation: false, variant_of: 'clip' });
    const rec = mediaFile(M, 'rec', 'audio');
    const c = db.contents.get(M)!;
    c.media = [clip.row, phone.row];
    c.audio = [{ id: 'a1', media_id: 'rec', kind: 'sermon', title_id: 'Khutbah', title_en: '', speaker: 'Ust. A', date: '2026-11-20', created_at: '2026-11-20T00:00:00Z', media: rec.row }];
    for (const f of [clip, phone, rec]) await store.put(buckets.private, `media/${M}/${f.row.sha256}.${f.row.ext}`, f.body, 'application/octet-stream');
    expect(await publishMosque(deps, M, OWNER)).toEqual({ ok: true, version: 1 });
    const { token } = await pair();
    const files = ((await deviceSync(deps, { token })).body as { media: { file: string }[] }).media.map((m) => m.file);
    expect(files.sort()).toEqual([clip, phone, rec].map((f) => `${f.row.sha256}.${f.row.ext}`).sort());
    // a recording whose file is missing refuses the publish, naming the recording
    await store.delete(buckets.private, `media/${M}/${rec.row.sha256}.mp3`);
    const bad = await publishMosque(deps, M, OWNER);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues[0]).toMatchObject({ path: 'content.audio' });
  });

  it('sync follows the current published version, not a failed one', async () => {
    await publishMosque(deps, M, OWNER);
    const c = db.contents.get(M)!;
    c.settings = { ...c.settings, jumuah: { time: 'noon' } };
    expect((await publishMosque(deps, M, OWNER)).ok).toBe(false);
    const { token } = await pair();
    expect((await deviceSync(deps, { token })).body).toMatchObject({ version: 1 });
  });

  it('sync before anything is published is 404', async () => {
    const { token } = await pair();
    expect(await deviceSync(deps, { token })).toEqual({ status: 404, body: { error: 'not_found' } });
  });

  it('unknown or missing token gets 401', async () => {
    for (const input of [{ token: 'x'.repeat(43) }, { token: '' }, {}, null]) {
      expect(await deviceSync(deps, input)).toEqual({ status: 401, body: { error: 'unauthorized' } });
      expect(await deviceAck(deps, { ...(input ?? {}), version: 1 })).toEqual({ status: 401, body: { error: 'unauthorized' } });
    }
  });

  it('revoked token gets 401', async () => {
    await publishMosque(deps, M, OWNER);
    const { token, deviceId } = await pair();
    expect((await deviceSync(deps, { token })).status).toBe(200);

    // Another mosque's owner cannot revoke it.
    expect(await revokeDevice(deps, { deviceId, mosqueId: OTHER })).toEqual({ status: 404, body: { error: 'not_found' } });
    expect((await deviceSync(deps, { token })).status).toBe(200);

    expect(await revokeDevice(deps, { deviceId, mosqueId: M })).toEqual({ status: 200, body: { ok: true } });
    const unauthorized = { status: 401, body: { error: 'unauthorized' } };
    expect(await deviceSync(deps, { token })).toEqual(unauthorized);
    expect(await deviceAck(deps, { token, version: 1 })).toEqual(unauthorized);
    expect(await deviceHeartbeat(deps, { token, health: { softwareVersion: '1' } })).toEqual(unauthorized);
    expect(db.devices.get(deviceId)!.revoked_at).toBe(T0.toISOString());
  });

  it('heartbeat stores health and last_heartbeat_at', async () => {
    const { token, deviceId } = await pair();
    clock = new Date(T0.getTime() + 30 * MIN);
    const health = {
      softwareVersion: '1.1.0',
      freeDiskMB: 5120,
      cpuTempC: 52.5,
      memAvailableMB: 300,
      clock: { state: 'trusted', reason: 'ntp' },
      lastSyncAt: '2026-11-23T03:20:00.000Z',
      lastVersion: 3,
    };
    expect(await deviceHeartbeat(deps, { token, health })).toMatchObject({ status: 200, body: { ok: true } });
    const d = db.devices.get(deviceId)!;
    expect(d.health).toEqual(health);
    expect(d.last_heartbeat_at).toBe(clock.toISOString());
    expect(d.software_version).toBe('1.1.0');
    expect(d.last_version).toBe(3);

    expect(await deviceHeartbeat(deps, { token, health: { softwareVersion: 5 } })).toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
    expect(await deviceHeartbeat(deps, { token, health: { ...health, clock: { state: 'evil' } } })).toEqual({
      status: 400,
      body: { error: 'invalid_request' },
    });
  });

  it('heartbeat drops unknown fields', async () => {
    const { token, deviceId } = await pair();
    await deviceHeartbeat(deps, { token, health: { softwareVersion: '1', extra: 'x'.repeat(1000) } });
    expect(db.devices.get(deviceId)!.health).toEqual({ softwareVersion: '1' });
  });

  it('ack stores last_version', async () => {
    const { token, deviceId } = await pair();
    expect(await deviceAck(deps, { token, version: 7 })).toEqual({ status: 200, body: { ok: true } });
    expect(db.devices.get(deviceId)!.last_version).toBe(7);
    expect((await deviceAck(deps, { token, version: -1 })).status).toBe(400);
    expect((await deviceAck(deps, { token, version: '7' })).status).toBe(400);
  });
});
