// Runs against the local Supabase stack (database + Storage S3). Skipped unless SUPABASE_URL or
// NEXT_PUBLIC_SUPABASE_URL is set; `corepack pnpm@9.15.0 test:int` loads apps/dashboard/.env.local.
// Every test mosque, device and object is created here with random ids and removed afterwards;
// the seed mosques are not touched.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { parseSnapshot } from '@masjid/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SupabaseCloudDb } from '../src/cloud-db';
import { claimPairing, deviceHeartbeat, deviceSync, pairStart, pairStatus, revokeDevice, type DeviceApiDeps } from '../src/device-api';
import { S3ObjectStore } from '../src/object-store';
import { publishMosque } from '../src/publish';
import { cloudDbContract, type Harness } from './cloud-db.contract';

const env = process.env;
const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const enabled = !!(url && env.SUPABASE_SERVICE_ROLE_KEY && env.S3_ENDPOINT);

function serviceClient(): SupabaseClient {
  return createClient(url!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

/** Creates a mosque with screens `main` and `women`; returns its id and public key. */
async function createMosque(sb: SupabaseClient, name: string) {
  const id = randomUUID();
  const rows = await must(
    sb.from('mosques').insert({ id, name, place: 'Uji', lat: -6.2, lng: 106.8, timezone: 'Asia/Jakarta', lang_secondary: 'en' }).select('public_key'),
  );
  try {
    await must(
      sb.from('screens').insert([
        { mosque_id: id, key: 'main', name_id: 'Aula utama', name_en: 'Main hall' },
        { mosque_id: id, key: 'women', name_id: 'Ruang muslimah', name_en: '' },
      ]),
    );
  } catch (e) {
    await sb.from('mosques').delete().eq('id', id);
    throw e;
  }
  return { id, publicKey: (rows as { public_key: string }[])[0]!.public_key };
}

describe.skipIf(!enabled)('local Supabase', () => {
  cloudDbContract('SupabaseCloudDb', async (): Promise<Harness> => {
    const sb = serviceClient();
    const a = await createMosque(sb, `Uji kontrak A ${randomUUID()}`);
    const b = await createMosque(sb, `Uji kontrak B ${randomUUID()}`);
    const devices: string[] = [];
    return {
      db: new SupabaseCloudDb(sb),
      mosqueId: a.id,
      otherMosqueId: b.id,
      publicKey: a.publicKey,
      async screenId(m, key) {
        const rows = await must(sb.from('screens').select('id').eq('mosque_id', m).eq('key', key));
        return (rows as { id: string }[])[0]!.id;
      },
      async publishRow(m) {
        const rows = await must(
          sb.from('content_versions').select('version, allocated_version, last_error, published_at, published_media').eq('mosque_id', m),
        );
        return (rows as never[])[0]!;
      },
      async deviceRow(id) {
        const rows = await must(
          sb.from('devices')
            .select('mosque_id, screen_id, token_hash, paired_at, last_heartbeat_at, last_version, software_version, health, revoked_at')
            .eq('id', id),
        );
        return (rows as never[])[0] ?? null;
      },
      async setNetwork(m, network) {
        await must(sb.from('mosque_network').upsert({ mosque_id: m, network }));
      },
      track(id) {
        devices.push(id);
      },
      async cleanup() {
        if (devices.length) await sb.from('devices').delete().in('id', devices);
        await sb.from('mosques').delete().in('id', [a.id, b.id]);
      },
    };
  });

  describe('content reads past the 1,000-row cap (PostgREST max_rows)', () => {
    const sb = enabled ? serviceClient() : (null as unknown as SupabaseClient);
    const OLD = 1001;
    const AUDIO = 201;
    const marker = `uji-batas-${randomUUID()}`;
    let mosqueId: string;

    beforeAll(async () => {
      mosqueId = (await createMosque(sb, `Uji batas baris ${randomUUID()}`)).id;
      const longAgo = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 60_000).toISOString();
      const many = <T>(f: (i: number) => T) => Array.from({ length: OLD }, (_, i) => f(i));
      // Old rows first (older created_at), then one current row of each kind, created last.
      await must(sb.from('events').insert(many((i) => ({ mosque_id: mosqueId, starts_at: longAgo(i), title_id: `Lama ${i}`, created_at: longAgo(i) }))));
      await must(sb.from('events').insert({ mosque_id: mosqueId, starts_at: '2099-01-01T03:00:00Z', title_id: 'Acara baru' }));
      await must(sb.from('announcements').insert(many((i) => ({ mosque_id: mosqueId, text_id: `Lama ${i}`, ends_at: longAgo(i), created_at: longAgo(i) }))));
      await must(sb.from('announcements').insert({ mosque_id: mosqueId, text_id: 'Pengumuman baru' }));
      await must(sb.from('sermons').insert(many((i) => ({ mosque_id: mosqueId, date: longAgo(i * 1440).slice(0, 10), title_id: `Lama ${i}`, created_at: longAgo(i) }))));
      await must(sb.from('sermons').insert({ mosque_id: mosqueId, date: '2099-01-02', title_id: 'Khutbah baru' }));
      await must(sb.from('quotes').insert(many((i) => ({ mosque_id: mosqueId, kind: 'verse', text_id: `Lama ${i}`, ref_id: 'QS 1:1', active: false, created_at: longAgo(i) }))));
      await must(sb.from('quotes').insert({ mosque_id: mosqueId, kind: 'verse', text_id: 'Kutipan baru', ref_id: 'QS 2:255' }));
      await must(sb.from('news').insert(many((i) => ({ text_id: `${marker} lama ${i}`, publish_until: longAgo(i), created_at: longAgo(i) }))));
      await must(sb.from('news').insert({ text_id: `${marker} baru` }));
      // Not yet in its window: both window conditions are applied in the query.
      await must(sb.from('news').insert({ text_id: `${marker} nanti`, publish_from: '2099-01-01T00:00:00Z' }));
      // 201 recordings: the loader keeps the newest 200 by date (and their media), and the media
      // list carries no audio rows of its own.
      const audioMedia = await must(
        sb.from('media').insert(
          Array.from({ length: AUDIO }, (_, i) => ({
            mosque_id: mosqueId, kind: 'audio', sha256: createHash('sha256').update(`${marker}-${i}`).digest('hex'), ext: 'mp3', bytes: 10 + i,
            name: `rekaman ${i}`, in_rotation: false, duration_s: 60 + i,
          })),
        ).select('id, name'),
      );
      const byName = new Map((audioMedia as { id: string; name: string }[]).map((m) => [m.name, m.id]));
      await must(
        sb.from('audio_items').insert(
          Array.from({ length: AUDIO }, (_, i) => ({
            mosque_id: mosqueId, media_id: byName.get(`rekaman ${i}`)!, kind: 'class', title_id: `Rekaman ${i}`,
            date: new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
          })),
        ),
      );
    }, 60_000);

    afterAll(async () => {
      if (!enabled) return;
      await sb.from('news').delete().like('text_id', `${marker}%`);
      if (mosqueId) await sb.from('mosques').delete().eq('id', mosqueId);
    });

    it('current events, announcements, sermons, quotes and news are read even behind 1,001 old rows', async () => {
      const c = (await new SupabaseCloudDb(sb).loadMosqueContent(mosqueId, new Date()))!;
      expect(c.events.map((e) => e.title_id)).toEqual(['Acara baru']);
      expect(c.announcements.map((a) => a.text_id)).toEqual(['Pengumuman baru']);
      expect(c.sermons.map((s) => s.title_id)).toEqual(['Khutbah baru']);
      expect(c.quotes.filter((q) => q.mosque_id === mosqueId).map((q) => q.text_id)).toEqual(['Kutipan baru']);
      expect(c.news.filter((n) => n.text_id.startsWith(marker)).map((n) => n.text_id)).toEqual([`${marker} baru`]);
    });

    it('recordings: the newest 200 with their media, none in the media list', async () => {
      const c = (await new SupabaseCloudDb(sb).loadMosqueContent(mosqueId, new Date()))!;
      expect(c.audio).toHaveLength(200);
      expect(c.audio.some((a) => a.title_id === 'Rekaman 0')).toBe(false); // the oldest is cut
      expect(c.audio.some((a) => a.title_id === 'Rekaman 200')).toBe(true);
      expect(c.audio[0]!.media).toMatchObject({ kind: 'audio', ext: 'mp3', variant_of: null });
      expect(typeof c.audio[0]!.media.bytes).toBe('number');
      expect(c.audio.every((a) => a.media.id === a.media_id)).toBe(true);
      expect(c.media.some((m) => m.kind === 'audio')).toBe(false);
    });
  });

  describe('publish → pair → sync end to end', () => {
    const sb = enabled ? serviceClient() : (null as unknown as SupabaseClient);
    const store = new S3ObjectStore({
      endpoint: env.S3_ENDPOINT ?? 'http://unset',
      region: env.S3_REGION ?? 'local',
      accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
      forcePathStyle: true,
      publicBaseUrl: `${url}/storage/v1/object/public/${env.S3_PUBLIC_BUCKET ?? 'masjid-public'}`,
    });
    const buckets = { public: env.S3_PUBLIC_BUCKET ?? 'masjid-public', private: env.S3_PRIVATE_BUCKET ?? 'masjid-private' };
    let deps: DeviceApiDeps;
    let mosque: { id: string; publicKey: string };
    const objects: [string, string][] = [];
    const devices: string[] = [];
    const body = new Uint8Array(randomBytes(256));
    const sha256 = createHash('sha256').update(body).digest('hex');
    let clip: { b: Uint8Array; sha: string; tag: string };
    let clipPhone: typeof clip;
    let rec: typeof clip;

    beforeAll(async () => {
      deps = { db: new SupabaseCloudDb(sb), store, now: () => new Date(), buckets };
      mosque = await createMosque(sb, `Uji alur ${randomUUID()}`);
      await must(sb.from('sermons').insert({ mosque_id: mosque.id, date: '2030-01-04', title_id: 'Keutamaan sedekah', khatib: 'K', imam: 'I' }));
      await must(
        sb.from('media').insert({
          mosque_id: mosque.id, kind: 'image', sha256, ext: 'jpg', bytes: body.byteLength,
          name: 'Masjid Agung Demak', place_id: 'Demak', credit: 'Panitia', licence: 'CC BY 4.0',
        }),
      );
      objects.push([buckets.private, `media/${mosque.id}/${sha256}.jpg`]);
      // A video with its phone variant, and one recording.
      const mk = (tag: string) => {
        const b = new Uint8Array(randomBytes(128));
        return { b, sha: createHash('sha256').update(b).digest('hex'), tag };
      };
      for (const f of [(clip = mk('clip')), (clipPhone = mk('phone')), (rec = mk('rec'))]) objects.push([buckets.private, `media/${mosque.id}/${f.sha}.${f.tag === 'rec' ? 'mp3' : 'mp4'}`]);
      const base = { mosque_id: mosque.id, place_id: '', credit: '', licence: '' };
      const video = (await must(sb.from('media').insert({ ...base, kind: 'video', sha256: clip.sha, ext: 'mp4', bytes: clip.b.byteLength, name: 'Klip', sort: 5 }).select('id'))) as { id: string }[];
      await must(sb.from('media').insert({ ...base, kind: 'video', sha256: clipPhone.sha, ext: 'mp4', bytes: clipPhone.b.byteLength, name: 'Klip HP', in_rotation: false, variant_of: video[0]!.id }));
      const audio = (await must(sb.from('media').insert({ ...base, kind: 'audio', sha256: rec.sha, ext: 'mp3', bytes: rec.b.byteLength, name: 'Rekaman', in_rotation: false, duration_s: 90 }).select('id'))) as { id: string }[];
      await must(sb.from('audio_items').insert({ mosque_id: mosque.id, media_id: audio[0]!.id, kind: 'sermon', title_id: 'Khutbah Jumat', speaker: 'Ust. A', date: '2030-01-04' }));
      await must(sb.from('mosque_network').insert({ mosque_id: mosque.id, network: { ssid: 'Jamaah Uji', password: 'sandi-uji-12345' } }));
    });

    afterAll(async () => {
      if (!enabled || !mosque) return;
      objects.push([buckets.public, `v/${mosque.publicKey}.json`]);
      for (let v = 1; v <= 5; v++) objects.push([buckets.private, `snapshots/${mosque.id}/${v}.json`]);
      for (const [b, k] of objects) await store.delete(b, k).catch(() => {});
      if (devices.length) await sb.from('devices').delete().in('id', devices);
      await sb.from('mosques').delete().eq('id', mosque.id);
    });

    it('refuses to publish while the photo is not uploaded', async () => {
      const r = await publishMosque(deps, mosque.id, null);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.issues[0]!.message.id).toContain('Masjid Agung Demak');
      const row = await must(sb.from('content_versions').select('version, last_error').eq('mosque_id', mosque.id));
      expect((row as { version: number; last_error: string }[])[0]).toMatchObject({ version: 0 });
      expect((row as { last_error: string }[])[0]!.last_error).toContain('Masjid Agung Demak');
      expect((await fetch(store.publicUrl(`v/${mosque.publicKey}.json`))).status).not.toBe(200);
    });

    it('publishes, pairs, hands the token over once, and syncs a parseable snapshot', async () => {
      await store.put(buckets.private, `media/${mosque.id}/${sha256}.jpg`, body, 'image/jpeg');
      // The recording is still missing: the publish names it and nothing goes live.
      const missing = await publishMosque(deps, mosque.id, null);
      expect(missing.ok).toBe(false);
      for (const f of [clip, clipPhone]) await store.put(buckets.private, `media/${mosque.id}/${f.sha}.mp4`, f.b, 'video/mp4');
      await store.put(buckets.private, `media/${mosque.id}/${rec.sha}.mp3`, rec.b, 'audio/mpeg');
      const pub = await publishMosque(deps, mosque.id, null);
      expect(pub.ok).toBe(true);
      if (!pub.ok) return;

      const vfile = await fetch(store.publicUrl(`v/${mosque.publicKey}.json`));
      expect(vfile.status).toBe(200);
      expect(vfile.headers.get('cache-control')).toContain('no-cache');
      expect(await vfile.json()).toEqual({ version: pub.version });

      const start = await pairStart(deps, { softwareVersion: '0.2.0' });
      expect(start.status).toBe(200);
      const s = start.body as { deviceId: string; pairingSecret: string; code: string };
      devices.push(s.deviceId);
      expect((await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })).body).toEqual({ state: 'pending' });

      expect(await claimPairing(deps, { code: s.code, mosqueId: mosque.id, screenKey: 'women', actorUserId: null })).toEqual({
        status: 200,
        body: { deviceId: s.deviceId },
      });
      expect((await claimPairing(deps, { code: s.code, mosqueId: mosque.id, screenKey: 'main', actorUserId: null })).status).toBe(409);

      const st = await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret });
      const paired = st.body as { state: string; token: string; mosqueId: string; versionUrl: string };
      expect(paired).toMatchObject({ state: 'paired', mosqueId: mosque.id, screenKey: 'women' });
      expect(typeof paired.token).toBe('string');
      expect(await (await fetch(paired.versionUrl)).json()).toEqual({ version: pub.version });
      expect((await pairStatus(deps, { deviceId: s.deviceId, pairingSecret: s.pairingSecret })).body).toEqual({ state: 'paired' });

      const sync = await deviceSync(deps, { token: paired.token });
      expect(sync.status).toBe(200);
      const sb2 = sync.body as { version: number; snapshotUrl: string; media: { file: string; sha256: string; bytes: number; url: string }[] };
      expect(sb2.version).toBe(pub.version);
      // Every sync answer carries the version-file URL and the screen (the hub follows changes).
      expect(sync.body).toMatchObject({ versionUrl: paired.versionUrl, screenKey: 'women' });
      const snapRes = await fetch(sb2.snapshotUrl);
      expect(snapRes.status).toBe(200);
      const snap = parseSnapshot(await snapRes.json());
      expect(snap.version).toBe(pub.version);
      expect(snap.mosque.id).toBe(mosque.id);
      expect(snap.content.sermon?.title.id).toBe('Keutamaan sedekah');
      expect(snap.content.photos.map((p) => [p.file, p.phone])).toEqual([
        [`${sha256}.jpg`, undefined],
        [`${clip.sha}.mp4`, `${clipPhone.sha}.mp4`],
      ]);
      expect(snap.content.audio).toEqual([
        { file: `${rec.sha}.mp3`, title: { id: 'Khutbah Jumat', en: 'Khutbah Jumat' }, speaker: 'Ust. A', date: '2030-01-04', kind: 'sermon', durationS: 90, bytes: rec.b.byteLength },
      ]);
      // The hotspot's password reaches the hub, never the snapshot.
      expect(sync.body).toMatchObject({ network: { ssid: 'Jamaah Uji', password: 'sandi-uji-12345' } });
      expect(JSON.stringify(snap)).not.toContain('sandi-uji-12345');

      expect(sb2.media.map((m) => m.file).sort()).toEqual([`${sha256}.jpg`, `${clip.sha}.mp4`, `${clipPhone.sha}.mp4`, `${rec.sha}.mp3`].sort());
      expect(sb2.media.find((m) => m.file === `${sha256}.jpg`)).toMatchObject({ sha256, bytes: body.byteLength });
      const media = new Uint8Array(await (await fetch(sb2.media.find((m) => m.file === `${sha256}.jpg`)!.url)).arrayBuffer());
      expect(createHash('sha256').update(media).digest('hex')).toBe(sha256);

      expect((await deviceHeartbeat(deps, { token: paired.token, health: { softwareVersion: '0.2.0', freeDiskMB: 1000 } })).status).toBe(200);

      // Invalid content keeps the last version live.
      await must(sb.from('mosque_settings').update({ jumuah: { time: '25:00' } }).eq('mosque_id', mosque.id));
      const bad = await publishMosque(deps, mosque.id, null);
      expect(bad.ok).toBe(false);
      expect(await (await fetch(paired.versionUrl)).json()).toEqual({ version: pub.version });
      expect((await deviceSync(deps, { token: paired.token })).body).toMatchObject({ version: pub.version });

      expect((await revokeDevice(deps, { deviceId: s.deviceId, mosqueId: mosque.id })).status).toBe(200);
      expect(await deviceSync(deps, { token: paired.token })).toEqual({ status: 401, body: { error: 'unauthorized' } });
    });
  });
});
