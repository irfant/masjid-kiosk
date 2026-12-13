import { createHash } from 'node:crypto';
import { MemoryObjectStore } from '@masjid/cloud';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const USER = '00000000-0000-4000-8000-0000000000a2';
const BODY = new Uint8Array(1234).fill(7);
const SHA = createHash('sha256').update(BODY).digest('hex');

type Row = Record<string, unknown>;
const state = {
  user: { id: USER } as { id: string } | null,
  memberOf: [A] as string[],
  admin: false,
  media: [] as Row[],
  inserted: [] as Row[],
  insertError: null as { code: string } | null,
  store: new MemoryObjectStore(),
};
const publishAfterSave = vi.fn();

function client() {
  return {
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    rpc: async () => ({ data: state.admin, error: null }),
    from(table: string) {
      const where: [string, unknown][] = [];
      let insert: Row | null = null;
      let orMosque: string | null = null;
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => (where.push([c, v]), q),
        or: (expr: string) => ((orMosque = /mosque_id\.eq\.([^,]+)/.exec(expr)?.[1] ?? null), q),
        order: () => q,
        limit: () => q,
        insert: (p: Row) => ((insert = p), q),
        maybeSingle: async () => {
          if (table === 'mosque_members') {
            const m = where.find(([c]) => c === 'mosque_id')?.[1] as string;
            return { data: state.memberOf.includes(m) ? { role: 'editor' } : null, error: null };
          }
          return { data: null, error: null };
        },
        then: (res: (v: unknown) => void) => {
          if (table === 'media' && insert) {
            state.inserted.push(insert);
            return state.insertError ? res({ data: null, error: state.insertError }) : res({ data: [{ id: 'new-id' }], error: null });
          }
          const rows = state.media.filter((r) => where.every(([c, v]) => r[c] === v) && (orMosque === null || r.mosque_id === null || r.mosque_id === orMosque));
          return res({ data: rows, error: null });
        },
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }));
vi.mock('@/lib/cloud', () => ({
  getCloudDeps: () => ({ store: state.store, buckets: { public: 'masjid-public', private: 'masjid-private' } }),
}));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...a) }));

const { POST: presign } = await import('@/app/api/media/presign/route');
const { POST: complete } = await import('@/app/api/media/complete/route');

let ipSeq = 0;
function post(path: string, body: unknown, raw?: string, type = 'application/json'): Request {
  return new Request(`http://localhost:3000/api/media/${path}`, {
    method: 'POST',
    headers: { 'content-type': type, 'x-forwarded-for': `203.0.113.${++ipSeq}` },
    body: raw ?? JSON.stringify(body),
  });
}
const decl = (over: Row = {}) => ({ mosqueId: A, sha256: SHA, ext: 'jpg', bytes: 1234, kind: 'image', contentType: 'image/jpeg', ...over });
const meta = (over: Row = {}) => ({
  ...decl(),
  name: 'Masjid Demak',
  place_id: 'Demak',
  place_en: 'Demak',
  credit: 'Budi',
  licence: 'CC BY 4.0',
  ownPhoto: false,
  in_rotation: true,
  ...over,
});

beforeEach(() => {
  state.user = { id: USER };
  state.memberOf = [A];
  state.admin = false;
  state.media = [];
  state.inserted = [];
  state.insertError = null;
  state.store = new MemoryObjectStore();
  publishAfterSave.mockReset().mockResolvedValue({ ok: true, version: 7 });
});

describe('POST /api/media/presign', () => {
  it('presign refuses non-member', async () => {
    const res = await presign(post('presign', decl({ mosqueId: B })));
    expect(res.status).toBe(403);
    expect(state.inserted).toEqual([]);
  });

  it('refuses a signed-out caller', async () => {
    state.user = null;
    expect((await presign(post('presign', decl()))).status).toBe(401);
  });

  it('returns a presigned PUT for the content-addressed key', async () => {
    const res = await presign(post('presign', decl()));
    expect(res.status).toBe(200);
    const { url } = (await res.json()) as { url: string };
    expect(url).toContain(`masjid-private/media/${A}/${SHA}.jpg`);
    expect(url).toContain('length=1234');
    expect(url).toContain('type=image%2Fjpeg');
    expect(url).toContain('expires=900');
  });

  it('says exists only for this mosque\'s own rows (P2-R6/R7)', async () => {
    state.media = [{ mosque_id: B, sha256: SHA, ext: 'jpg' }];
    expect(await (await presign(post('presign', decl()))).json()).toHaveProperty('url');
    state.media = [{ mosque_id: null, sha256: SHA, ext: 'jpg' }];
    expect(await (await presign(post('presign', decl()))).json()).toHaveProperty('url');
    state.media = [{ mosque_id: A, sha256: SHA, ext: 'jpg' }];
    expect(await (await presign(post('presign', decl()))).json()).toEqual({ exists: true });
  });

  it('a member of B presigning a hash that A holds gets a key under B\'s prefix, never A\'s (P2-R7)', async () => {
    state.memberOf = [B];
    state.media = [{ mosque_id: A, sha256: SHA, ext: 'jpg' }];
    const { url } = (await (await presign(post('presign', decl({ mosqueId: B })))).json()) as { url: string };
    expect(url).toContain(`masjid-private/media/${B}/${SHA}.jpg`);
    expect(url).not.toContain(`/media/${A}/`);
  });

  it('requires a JSON content type', async () => {
    expect((await presign(post('presign', decl(), undefined, 'text/plain'))).status).toBe(415);
    expect((await complete(post('complete', meta(), undefined, 'application/x-www-form-urlencoded'))).status).toBe(415);
  });

  it('validates the declaration', async () => {
    const bad = [
      decl({ sha256: 'xyz' }),
      decl({ sha256: 'A'.repeat(64) }),
      decl({ ext: 'png' }),
      decl({ bytes: 0 }),
      decl({ bytes: 1.5 }),
      decl({ bytes: 11 * 1024 * 1024 }),
      decl({ contentType: 'video/mp4' }),
      decl({ kind: 'video' }),
      decl({ ext: 'mp4', kind: 'video', contentType: 'video/mp4', bytes: 200 * 1024 * 1024 + 1 }),
      decl({ mosqueId: 'nope' }),
    ];
    for (const b of bad) expect((await presign(post('presign', b))).status, JSON.stringify(b)).toBe(400);
    const ok = decl({ ext: 'mp4', kind: 'video', contentType: 'video/mp4', bytes: 200 * 1024 * 1024 });
    expect((await presign(post('presign', ok))).status).toBe(200);
  });

  it('rejects malformed and oversized bodies', async () => {
    expect((await presign(post('presign', null, '{nope'))).status).toBe(400);
    expect((await presign(post('presign', null, JSON.stringify({ pad: 'x'.repeat(20_000) })))).status).toBe(413);
  });

  it('rate limits per user', async () => {
    state.user = { id: '00000000-0000-4000-8000-0000000000ff' };
    state.memberOf = [A];
    let last = 200;
    for (let i = 0; i < 61; i++) last = (await presign(post('presign', decl()))).status;
    expect(last).toBe(429);
  });
});

describe('POST /api/media/complete', () => {
  const store = (body: Uint8Array = BODY, owner = A, sha = SHA) => state.store.put('masjid-private', `media/${owner}/${sha}.jpg`, body, 'image/jpeg');

  it('complete rejects size mismatch', async () => {
    await store(new Uint8Array(999));
    const res = await complete(post('complete', meta()));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; message: { id: string } };
    expect(body.error).toBe('size_mismatch');
    expect(body.message.id).toMatch(/ukuran/i);
    expect(state.inserted).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('rejects when nothing was uploaded', async () => {
    const res = await complete(post('complete', meta()));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('not_uploaded');
  });

  it('a hash this mosque never uploaded is not_uploaded, whatever another mosque holds (no oracle)', async () => {
    state.memberOf = [A, B];
    await store(BODY, A); // A holds the file under A's prefix
    const res = await complete(post('complete', meta({ mosqueId: B })));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('not_uploaded');
    expect(state.inserted).toEqual([]);
    expect(state.store.objects.has(`masjid-private/media/${A}/${SHA}.jpg`)).toBe(true);
  });

  it('a tampered upload (other bytes, same size) is rejected and removed', async () => {
    await store(new Uint8Array(1234).fill(9));
    const res = await complete(post('complete', meta()));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; message: { id: string } };
    expect(body.error).toBe('hash_mismatch');
    expect(body.message.id).toMatch(/dibuang/);
    expect(state.store.objects.has(`masjid-private/media/${A}/${SHA}.jpg`)).toBe(false);
    expect(state.inserted).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('an object that vanished before hashing is not_uploaded, not a mismatch', async () => {
    const real = state.store.sha256.bind(state.store);
    let res: Response;
    try {
      state.store.sha256 = async () => null;
      await store();
      res = await complete(post('complete', meta()));
    } finally {
      state.store.sha256 = real;
    }
    expect(((await res.json()) as { error: string }).error).toBe('not_uploaded');
  });

  it('a duplicate caught by the unique index is also "already there"', async () => {
    await store();
    state.insertError = { code: '23505' };
    expect((await complete(post('complete', meta()))).status).toBe(409);
  });

  it('refuses non-members', async () => {
    await store();
    expect((await complete(post('complete', meta({ mosqueId: B })))).status).toBe(403);
    expect(state.inserted).toEqual([]);
  });

  it('requires credit and licence unless it is the mosque\'s own photo', async () => {
    await store();
    expect((await complete(post('complete', meta({ credit: '' })))).status).toBe(400);
    expect((await complete(post('complete', meta({ licence: '  ' })))).status).toBe(400);
    expect(state.inserted).toEqual([]);
    const own = await complete(post('complete', meta({ credit: '', licence: '', ownPhoto: true })));
    expect(own.status).toBe(200);
    expect(state.inserted[0]).toMatchObject({ credit: '', licence: '' });
  });

  it('inserts the row for this mosque and publishes', async () => {
    await store();
    const res = await complete(post('complete', meta()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: 7, id: 'new-id' });
    expect(state.inserted).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({
      mosque_id: A, kind: 'image', sha256: SHA, ext: 'jpg', bytes: 1234, name: 'Masjid Demak', credit: 'Budi', licence: 'CC BY 4.0', in_rotation: true,
    });
    expect(state.inserted[0]).not.toHaveProperty('ownPhoto');
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
  });

  it('answers saved-but-not-sent when publishing fails', async () => {
    await store();
    publishAfterSave.mockResolvedValue({ ok: false, issues: [{ path: 'publish', message: { id: 'x', en: 'y' } }] });
    const body = (await (await complete(post('complete', meta()))).json()) as { ok: boolean; saved: boolean };
    expect(body).toMatchObject({ ok: false, saved: true });
  });

  it('refuses a duplicate of the mosque\'s own file', async () => {
    await store();
    state.media = [{ mosque_id: A, sha256: SHA, ext: 'jpg' }];
    const res = await complete(post('complete', meta()));
    expect(res.status).toBe(409);
    expect(state.inserted).toEqual([]);
  });

  it('refuses a non-boolean rotation flag and over-long text', async () => {
    await store();
    expect((await complete(post('complete', meta({ in_rotation: 'yes' })))).status).toBe(400);
    expect((await complete(post('complete', meta({ credit: 'x'.repeat(500) })))).status).toBe(400);
  });
});

// ------------------------------------------------------------- recordings and phone-sized copies
const ORIG = '11111111-0009-4000-8000-0000000000aa';
const MB = 1024 * 1024;
const audioDecl = (over: Row = {}) => ({ ...decl(), ext: 'mp3', kind: 'audio', contentType: 'audio/mpeg', ...over });
const variantDecl = (over: Row = {}) => ({ ...decl(), ext: 'mp4', kind: 'video', contentType: 'video/mp4', variantOf: ORIG, ...over });

describe('recordings (audio)', () => {
  const put = (ext = 'mp3', type = 'audio/mpeg') => state.store.put('masjid-private', `media/${A}/${SHA}.${ext}`, BODY, type);

  it('presigns mp3 and m4a up to 100 MB under the mosque\'s own key, and nothing else', async () => {
    const mp3 = (await (await presign(post('presign', audioDecl({ bytes: 100 * MB })))).json()) as { url: string };
    expect(mp3.url).toContain(`masjid-private/media/${A}/${SHA}.mp3`);
    expect(mp3.url).toContain('type=audio%2Fmpeg');
    const m4a = (await (await presign(post('presign', audioDecl({ ext: 'm4a', contentType: 'audio/mp4' })))).json()) as { url: string };
    expect(m4a.url).toContain(`${SHA}.m4a`);
    const bad = [
      audioDecl({ bytes: 100 * MB + 1 }),
      audioDecl({ ext: 'wav', contentType: 'audio/wav' }),
      audioDecl({ contentType: 'audio/mp4' }),
      audioDecl({ ext: 'm4a', contentType: 'audio/mpeg' }),
      audioDecl({ kind: 'video' }),
    ];
    for (const b of bad) expect((await presign(post('presign', b))).status, JSON.stringify(b)).toBe(400);
  });

  it('adds an audio row without credit, out of the TV rotation, with its length, and does not publish yet', async () => {
    await put();
    const res = await complete(post('complete', { ...audioDecl(), name: 'Kajian Subuh', duration_s: 754 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: 'new-id' });
    expect(state.inserted[0]).toMatchObject({ mosque_id: A, kind: 'audio', ext: 'mp3', name: 'Kajian Subuh', duration_s: 754, in_rotation: false, variant_of: null, credit: '', licence: '' });
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('ignores a nonsense length and a request for the TV rotation', async () => {
    await put();
    await complete(post('complete', { ...audioDecl(), name: 'x', duration_s: -3, in_rotation: true }));
    expect(state.inserted[0]).toMatchObject({ duration_s: null, in_rotation: false });
  });

  it('reuses a recording the mosque already holds instead of refusing it', async () => {
    await put();
    state.media = [{ id: 'existing-id', mosque_id: A, sha256: SHA, ext: 'mp3' }];
    const res = await complete(post('complete', { ...audioDecl(), name: 'again' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: 'existing-id', reused: true });
    expect(state.inserted).toEqual([]);
  });
});

describe('phone-sized copies (variants)', () => {
  const put = () => state.store.put('masjid-private', `media/${A}/${SHA}.mp4`, BODY, 'video/mp4');
  const original = (over: Row = {}) => ({ id: ORIG, mosque_id: A, kind: 'video', variant_of: null, ...over });

  it('limits a variant to 200 MB, like an original, and ties it to a video mp4', async () => {
    expect((await presign(post('presign', variantDecl({ bytes: 200 * MB })))).status).toBe(200);
    expect((await presign(post('presign', variantDecl({ bytes: 200 * MB + 1 })))).status).toBe(400);
    expect((await presign(post('presign', variantDecl({ variantOf: 'nope' })))).status).toBe(400);
    expect((await presign(post('presign', { ...decl(), variantOf: ORIG }))).status).toBe(400); // an image cannot be a variant
    // the original itself still goes up to 200 MB
    expect((await presign(post('presign', variantDecl({ variantOf: undefined, bytes: 150 * MB })))).status).toBe(200);
  });

  it('adds the variant row of a video of this mosque, out of rotation without credit, and publishes', async () => {
    await put();
    state.media = [original()];
    const res = await complete(post('complete', { ...variantDecl(), name: 'Khutbah', in_rotation: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, version: 7, id: 'new-id' });
    expect(state.inserted[0]).toMatchObject({ mosque_id: A, kind: 'video', ext: 'mp4', variant_of: ORIG, in_rotation: false, credit: '', licence: '' });
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
  });

  it('refuses an original that is another mosque\'s, not a video, or itself a variant', async () => {
    await put();
    for (const rows of [[], [original({ mosque_id: B })], [original({ kind: 'audio' })], [original({ variant_of: 'x' })]]) {
      state.media = rows;
      const res = await complete(post('complete', { ...variantDecl(), name: 'v' }));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('invalid_variant');
    }
    expect(state.inserted).toEqual([]);
  });

  it('maps the database check (23514) to a plain refusal', async () => {
    await put();
    state.media = [original()];
    state.insertError = { code: '23514' };
    const res = await complete(post('complete', { ...variantDecl(), name: 'v' }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { message: { id: string } }).message.id).toContain('Versi ponsel');
  });
});
