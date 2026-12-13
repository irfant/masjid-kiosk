import { parseSnapshot } from '@masjid/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryCloudDb } from '../src/cloud-db';
import { MemoryObjectStore } from '../src/object-store';
import { parsePublishError, publishMosque, type PublishDeps } from '../src/publish';
import { photo, sampleContent } from './fixtures';

const M = '11111111-1111-4111-8111-111111111111';
const ACTOR = 'a1a1a1a1-0000-4000-8000-000000000001';
const NOW = new Date('2026-11-23T03:00:00Z');
const buckets = { public: 'masjid-public', private: 'masjid-private' };

let db: MemoryCloudDb;
let store: MemoryObjectStore;
let deps: PublishDeps;

beforeEach(() => {
  db = new MemoryCloudDb();
  store = new MemoryObjectStore();
  deps = { db, store, now: () => NOW, buckets };
});

const snapshotKey = (v: number) => `snapshots/${M}/${v}.json`;
const versionKey = 'v/pk-a.json';

function seedWithPhotos(n = 2, upload = true) {
  const photos = Array.from({ length: n }, (_, i) => photo(i === 0 ? M : null, `p${i}`, i));
  db.addMosque(sampleContent(M, { media: photos.map((p) => p.row) }), 'pk-a');
  if (upload) for (const p of photos) void store.put(buckets.private, `media/${p.row.mosque_id ?? 'platform'}/${p.row.sha256}.jpg`, p.body, 'image/jpeg');
  return photos;
}

function storageKeys() {
  return [...store.objects.keys()].sort();
}

describe('publishMosque', () => {
  it('publish writes snapshot and version and bumps version', async () => {
    const photos = seedWithPhotos(2);
    const r = await publishMosque(deps, M, ACTOR);
    expect(r).toEqual({ ok: true, version: 1 });

    const snap = parseSnapshot(JSON.parse(store.getText(buckets.private, snapshotKey(1))!));
    expect(snap.version).toBe(1);
    expect(snap.mosque.id).toBe(M);
    expect(snap.content.photos.map((p) => p.file)).toEqual(photos.map((p) => `${p.row.sha256}.jpg`));
    expect(store.objects.get(`${buckets.private}/${snapshotKey(1)}`)!.contentType).toBe('application/json');

    const vf = store.objects.get(`${buckets.public}/${versionKey}`)!;
    expect(new TextDecoder().decode(vf.body)).toBe('{"version":1}');
    expect(vf.contentType).toBe('application/json');
    expect(vf.cacheControl).toBe('no-cache');

    const row = db.publishRows.get(M)!;
    expect(row).toMatchObject({ version: 1, last_error: null, published_by: ACTOR, published_at: NOW.toISOString() });
    expect(await db.publishedState(M)).toEqual({
      version: 1,
      media: photos.map((p) => ({ file: `${p.row.sha256}.jpg`, sha256: p.row.sha256, bytes: p.row.bytes, key: `media/${p.row.mosque_id ?? 'platform'}/${p.row.sha256}.jpg` })),
    });

    expect(await publishMosque(deps, M, null)).toEqual({ ok: true, version: 2 });
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":2}');
    expect(store.getText(buckets.private, snapshotKey(1))).toBeDefined();
    expect(JSON.parse(store.getText(buckets.private, snapshotKey(2))!).version).toBe(2);
  });

  it('publish keeps last version on invalid content', async () => {
    seedWithPhotos(1);
    expect(await publishMosque(deps, M, ACTOR)).toEqual({ ok: true, version: 1 });
    const before = new Map([...store.objects].map(([k, v]) => [k, new TextDecoder().decode(v.body)]));

    const c = db.contents.get(M)!;
    c.settings = { ...c.settings, iqamah: { ...(c.settings.iqamah as object), isya: { mode: 'fixed', time: '25:00' } } };
    const r = await publishMosque(deps, M, ACTOR);

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.path)).toContain('iqamah.isya');
    expect(r.issues.find((i) => i.path === 'iqamah.isya')!.message.id).toMatch(/Isya/);
    // Storage is exactly as it was: same keys, same bodies.
    expect(new Map([...store.objects].map(([k, v]) => [k, new TextDecoder().decode(v.body)]))).toEqual(before);
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":1}');
    const row = db.publishRows.get(M)!;
    expect(row.version).toBe(1);
    expect(row.allocated_version).toBe(1); // no number was even allocated
    expect(row.last_error).not.toBeNull();
    expect(parsePublishError(row.last_error)).toEqual(r.issues);
    expect((await db.publishedState(M))!.version).toBe(1);

    // Fixing the content publishes the next number and clears the error.
    c.settings = { ...c.settings, iqamah: { ...(c.settings.iqamah as object), isya: { mode: 'fixed', time: '19:30' } } };
    expect(await publishMosque(deps, M, ACTOR)).toEqual({ ok: true, version: 2 });
    expect(db.publishRows.get(M)!.last_error).toBeNull();
  });

  it('publish refuses when a photo file is missing from storage, naming it', async () => {
    const [p] = seedWithPhotos(1, false);
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]!.path).toBe('content.photos');
    expect(r.issues[0]!.message.id).toContain(p!.row.name);
    expect(r.issues[0]!.message.en).toContain(p!.row.name);
    expect(storageKeys()).toEqual([]);
    expect(db.publishRows.get(M)).toMatchObject({ version: 0, allocated_version: 0 });
    expect(parsePublishError(db.publishRows.get(M)!.last_error)).toEqual(r.issues);
  });

  it('publish refuses when a stored file has the wrong size', async () => {
    const [p] = seedWithPhotos(1, false);
    await store.put(buckets.private, `media/${p!.row.mosque_id}/${p!.row.sha256}.jpg`, new Uint8Array(3), 'image/jpeg');
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    expect(db.publishRows.get(M)!.version).toBe(0);
    expect(store.getText(buckets.public, versionKey)).toBeUndefined();
  });

  it('a file stored under another owner\'s prefix does not count (P2-R7)', async () => {
    const [p] = seedWithPhotos(1, false);
    await store.put(buckets.private, `media/other-mosque/${p!.row.sha256}.jpg`, p!.body, 'image/jpeg');
    await store.put(buckets.private, `media/${p!.row.sha256}.jpg`, p!.body, 'image/jpeg'); // the old shared key
    expect((await publishMosque(deps, M, ACTOR)).ok).toBe(false);
    await store.put(buckets.private, `media/${M}/${p!.row.sha256}.jpg`, p!.body, 'image/jpeg');
    expect(await publishMosque(deps, M, ACTOR)).toEqual({ ok: true, version: 1 });
    expect((await db.publishedState(M))!.media[0]!.key).toBe(`media/${M}/${p!.row.sha256}.jpg`);
  });

  it('the logo file is checked and listed like a photo', async () => {
    const logo = photo(M, 'logo');
    logo.row.in_rotation = false;
    const c = sampleContent(M, { media: [logo.row] });
    c.mosque.logo_media_id = 'logo';
    db.addMosque(c, 'pk-a');
    let r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    await store.put(buckets.private, `media/${M}/${logo.row.sha256}.jpg`, logo.body, 'image/jpeg');
    r = await publishMosque(deps, M, ACTOR);
    expect(r).toEqual({ ok: true, version: 1 });
    expect((await db.publishedState(M))!.media.map((m) => m.file)).toEqual([`${logo.row.sha256}.jpg`]);
  });

  it('writes the snapshot before the version file', async () => {
    seedWithPhotos(1);
    const order: string[] = [];
    const put = store.put.bind(store);
    store.put = async (b, k, body, type, cc) => {
      order.push(`${b}/${k}`);
      return put(b, k, body, type, cc);
    };
    const rec = db.recordPublish.bind(db);
    db.recordPublish = async (...args) => {
      order.push('record');
      return rec(...args);
    };
    await publishMosque(deps, M, ACTOR);
    // Snapshot, then the version file, then the record, then the converging version-file write.
    expect(order).toEqual([`${buckets.private}/${snapshotKey(1)}`, `${buckets.public}/${versionKey}`, 'record', `${buckets.public}/${versionKey}`]);
  });

  it('a storage failure never leaves the version file pointing at a missing snapshot', async () => {
    seedWithPhotos(1);
    expect(await publishMosque(deps, M, ACTOR)).toEqual({ ok: true, version: 1 });
    const put = store.put.bind(store);
    store.put = async (b, k, body, type, cc) => {
      if (k.startsWith('snapshots/')) throw new Error('S3 down');
      return put(b, k, body, type, cc);
    };
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues[0]!.path).toBe('publish');
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":1}');
    expect((await db.publishedState(M))!.version).toBe(1);
    expect(db.publishRows.get(M)!.last_error).not.toBeNull();

    store.put = put;
    const ok = await publishMosque(deps, M, ACTOR);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.version).toBeGreaterThan(1); // a skipped number is fine
    expect(store.getText(buckets.public, versionKey)).toBe(`{"version":${ok.version}}`);
    expect(store.getText(buckets.private, snapshotKey(ok.version))).toBeDefined();
  });

  it('concurrent publishes never reuse a number and the version file ends on the newest', async () => {
    seedWithPhotos(1);
    const rs = await Promise.all([publishMosque(deps, M, ACTOR), publishMosque(deps, M, ACTOR), publishMosque(deps, M, ACTOR)]);
    const versions = rs.map((r) => (r.ok ? r.version : -1)).sort();
    expect(versions).toEqual([1, 2, 3]);
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":3}');
    expect((await db.publishedState(M))!.version).toBe(3);
  });

  it('a version file written late by an older publish is corrected', async () => {
    seedWithPhotos(1);
    // Publish A allocates 1, publish B allocates 2 and finishes first; A's version file write
    // lands after B's. A must put the newest number back.
    const put = store.put.bind(store);
    let releaseA!: () => void;
    const aWaits = new Promise<void>((r) => (releaseA = r));
    store.put = async (b, k, body, type, cc) => {
      if (k === versionKey && String(body) === '{"version":1}') await aWaits;
      return put(b, k, body, type, cc);
    };
    const a = publishMosque(deps, M, ACTOR);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    const b = await publishMosque(deps, M, ACTOR);
    expect(b).toEqual({ ok: true, version: 2 });
    releaseA();
    expect(await a).toEqual({ ok: true, version: 1 });
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":2}');
  });

  // Review fix 1: the version file must converge to the published version whatever order the
  // storage writes and database records of overlapping publishes land in.
  const ticks = async (n = 5) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
  };
  function gate() {
    let open!: () => void;
    const p = new Promise<void>((r) => (open = r));
    return { wait: () => p, open };
  }
  function slowVersionFile(version: number, g: { wait: () => Promise<void> }) {
    const prev = store.put.bind(store);
    store.put = async (b, k, body, type, cc) => {
      if (k === versionKey && String(body) === `{"version":${version}}`) await g.wait();
      return prev(b, k, body, type, cc);
    };
  }
  function slowRecord(version: number, g: { wait: () => Promise<void> }) {
    const prev = db.recordPublish.bind(db);
    db.recordPublish = async (m, v, ...rest) => {
      if (v === version) await g.wait();
      return prev(m, v, ...rest);
    };
  }

  it('two overlapping publishes: A records before B, A version file lands after B', async () => {
    seedWithPhotos(1);
    const aPut = gate();
    const bRecord = gate();
    slowVersionFile(1, aPut);
    slowRecord(2, bRecord);
    const a = publishMosque(deps, M, null);
    await ticks();
    const b = publishMosque(deps, M, null);
    await ticks(); // B wrote vfile=2 and waits in recordPublish
    aPut.open();
    expect(await a).toEqual({ ok: true, version: 1 }); // A's vfile=1 landed, A recorded 1
    bRecord.open();
    expect(await b).toEqual({ ok: true, version: 2 });
    expect((await db.publishedState(M))!.version).toBe(2);
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":2}');
  });

  it('three overlapping publishes converge on the newest', async () => {
    seedWithPhotos(1);
    const aPut = gate();
    const bRecord = gate();
    const cRecord = gate();
    slowVersionFile(1, aPut);
    slowRecord(2, bRecord);
    slowRecord(3, cRecord);
    const a = publishMosque(deps, M, null);
    await ticks();
    const b = publishMosque(deps, M, null);
    await ticks();
    const c = publishMosque(deps, M, null);
    await ticks(); // B and C wrote their version files and wait in recordPublish
    aPut.open();
    expect(await a).toEqual({ ok: true, version: 1 });
    bRecord.open();
    expect(await b).toEqual({ ok: true, version: 2 });
    cRecord.open();
    expect(await c).toEqual({ ok: true, version: 3 });
    expect((await db.publishedState(M))!.version).toBe(3);
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":3}');
    expect(store.getText(buckets.private, snapshotKey(3))).toBeDefined();
  });

  it('a version file that never settles is reported, not swallowed', async () => {
    seedWithPhotos(1);
    const state = db.publishedState.bind(db);
    let bump = 0;
    db.publishedState = async (m) => {
      const s = (await state(m))!;
      return { ...s, version: s.version + ++bump }; // a newer publish lands every time we look
    };
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues[0]!.path).toBe('publish');
    expect(bump).toBe(5);
    expect(parsePublishError(db.publishRows.get(M)!.last_error)).toEqual(r.issues);
  });

  it('a version file write failing after the record is reported', async () => {
    seedWithPhotos(1);
    const rec = db.recordPublish.bind(db);
    db.recordPublish = async (...args) => {
      const v = await rec(...args);
      store.put = async () => {
        throw new Error('S3 down');
      };
      return v;
    };
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    expect((await db.publishedState(M))!.version).toBe(1);
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":1}'); // written before the record
    expect(db.publishRows.get(M)!.last_error).not.toBeNull();
  });

  it('recordPublish failing after the version file is written records last_error', async () => {
    seedWithPhotos(1);
    db.recordPublish = async () => {
      throw new Error('db hiccup');
    };
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues[0]!.path).toBe('publish');
    expect(parsePublishError(db.publishRows.get(M)!.last_error)).toEqual(r.issues);
    // The version file points at a snapshot that exists.
    expect(store.getText(buckets.public, versionKey)).toBe('{"version":1}');
    expect(store.getText(buckets.private, snapshotKey(1))).toBeDefined();
  });

  it('an older publish finishing late does not clear the error of a newer failed attempt', async () => {
    seedWithPhotos(1);
    let clock = new Date('2026-11-23T03:00:00Z');
    deps.now = () => clock;
    const aRecord = gate();
    slowRecord(1, aRecord);
    const a = publishMosque(deps, M, ACTOR); // starts at 03:00 with valid content
    await ticks();
    clock = new Date('2026-11-23T03:01:00Z');
    const c = db.contents.get(M)!;
    c.settings = { ...c.settings, jumuah: { time: '25:00' } };
    const bad = await publishMosque(deps, M, ACTOR); // newer attempt, invalid
    expect(bad.ok).toBe(false);
    aRecord.open();
    expect(await a).toEqual({ ok: true, version: 1 });
    expect(db.publishRows.get(M)!.version).toBe(1);
    expect(db.publishRows.get(M)!.last_error).not.toBeNull(); // still shows the newer problem

    clock = new Date('2026-11-23T03:02:00Z');
    c.settings = { ...c.settings, jumuah: { time: '12:00' } };
    expect(await publishMosque(deps, M, ACTOR)).toEqual({ ok: true, version: 2 });
    expect(db.publishRows.get(M)!.last_error).toBeNull();
  });

  it('an unknown mosque is reported, nothing written', async () => {
    const r = await publishMosque(deps, M, ACTOR);
    expect(r.ok).toBe(false);
    expect(storageKeys()).toEqual([]);
  });

  it('parsePublishError reads plain text too', () => {
    expect(parsePublishError(null)).toEqual([]);
    expect(parsePublishError('Jam iqamah Isya tidak valid')).toEqual([
      { path: '', message: { id: 'Jam iqamah Isya tidak valid', en: 'Jam iqamah Isya tidak valid' } },
    ]);
  });
});
