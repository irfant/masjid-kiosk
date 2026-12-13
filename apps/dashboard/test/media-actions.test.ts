import { MemoryObjectStore } from '@masjid/cloud';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const ID1 = '11111111-0009-4000-8000-000000000001';
const ID2 = '11111111-0009-4000-8000-000000000002';
const ID3 = '11111111-0009-4000-8000-000000000003';
const SHA2 = 'd'.repeat(64);
const SHA = 'c'.repeat(64);

type Row = Record<string, unknown>;
const state = { cascade: false, media: [] as Row[], rpcResult: 2 as number, rpcCalls: [] as unknown[], store: new MemoryObjectStore() };
const publishAfterSave = vi.fn();

function client() {
  return {
    rpc: async (name: string, args: unknown) => (state.rpcCalls.push([name, args]), { data: state.rpcResult, error: null }),
    from(table: string) {
      expect(table).toBe('media');
      const where: [string, unknown][] = [];
      let del = false;
      const match = () => state.media.filter((r) => where.every(([c, v]) => r[c] === v));
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => (where.push([c, v]), q),
        limit: () => q,
        delete: () => ((del = true), q),
        maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => {
          const rows = match();
          if (del) state.media = state.media.filter((r) => !rows.includes(r) && !(state.cascade && rows.some((o) => o.id === r.variant_of)));
          return res({ data: rows, error: null });
        },
      };
      return q;
    },
  };
}

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/access', () => ({ requireMember: async () => ({ user: { id: 'u1' }, role: 'editor' }) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }));
vi.mock('@/lib/cloud', () => ({ getCloudDeps: () => ({ store: state.store, buckets: { public: 'masjid-public', private: 'masjid-private' } }) }));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...a) }));

const { reorderMedia, deleteMedia } = await import('@/lib/media/actions');
const keyOf = `masjid-private/media/${A}/${SHA}.jpg`;

beforeEach(async () => {
  state.media = [{ id: ID1, mosque_id: A, sha256: SHA, ext: 'jpg' }];
  state.rpcResult = 2;
  state.cascade = false;
  state.rpcCalls = [];
  state.store = new MemoryObjectStore();
  await state.store.put('masjid-private', `media/${A}/${SHA}.jpg`, new Uint8Array(3), 'image/jpeg');
  publishAfterSave.mockReset().mockResolvedValue({ ok: true, version: 3 });
});

describe('media actions', () => {
  it('reorder is one database call, then one publish', async () => {
    const r = await reorderMedia(A, [ID2, ID1]);
    expect(r).toEqual({ ok: true, version: 3 });
    expect(state.rpcCalls).toEqual([['reorder_media', { p_mosque: A, p_ids: [ID2, ID1] }]]);
    expect(publishAfterSave).toHaveBeenCalledTimes(1);
  });

  it('reorder with an id the database did not find changes nothing and does not publish', async () => {
    state.rpcResult = 1;
    const r = await reorderMedia(A, [ID2, ID1]);
    expect(r.ok).toBe(false);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('reorder refuses bad input before touching the database', async () => {
    for (const bad of [[], 'x', [ID1, ID1], ['nope']]) expect((await reorderMedia(A, bad)).ok).toBe(false);
    expect(state.rpcCalls).toEqual([]);
  });

  it('deleting a row removes its object once published', async () => {
    expect(await deleteMedia(A, ID1)).toEqual({ ok: true, version: 3 });
    expect(state.media).toEqual([]);
    expect(state.store.objects.has(keyOf)).toBe(false);
  });

  it('keeps the object when the publish failed (the live snapshot still lists it)', async () => {
    publishAfterSave.mockResolvedValue({ ok: false, issues: [{ path: 'publish', message: { id: 'x', en: 'y' } }] });
    const r = await deleteMedia(A, ID1);
    expect(r).toMatchObject({ ok: false, saved: true });
    expect(state.media).toEqual([]);
    expect(state.store.objects.has(keyOf)).toBe(true);
  });

  it('keeps the object while another row of the same owner uses it', async () => {
    state.media.push({ id: ID2, mosque_id: A, sha256: SHA, ext: 'jpg' });
    await deleteMedia(A, ID1);
    expect(state.store.objects.has(keyOf)).toBe(true);
  });

  it("deleting a video also removes its phone-sized copy's object (the database cascades the row)", async () => {
    // a plain delete of a video: its variant row goes with it, here stood in for by a row we remove ourselves
    state.media = [
      { id: ID1, mosque_id: A, sha256: SHA, ext: 'mp4' },
      { id: ID3, mosque_id: A, sha256: SHA2, ext: 'mp4', variant_of: ID1 },
    ];
    await state.store.put('masjid-private', `media/${A}/${SHA}.mp4`, new Uint8Array(3), 'video/mp4');
    await state.store.put('masjid-private', `media/${A}/${SHA2}.mp4`, new Uint8Array(3), 'video/mp4');
    state.cascade = true;
    expect(await deleteMedia(A, ID1)).toEqual({ ok: true, version: 3 });
    expect(state.media).toEqual([]);
    expect(state.store.objects.has(`masjid-private/media/${A}/${SHA}.mp4`)).toBe(false);
    expect(state.store.objects.has(`masjid-private/media/${A}/${SHA2}.mp4`)).toBe(false);
  });

  it('a row that is not there is "gone"', async () => {
    expect((await deleteMedia(A, ID2)).ok).toBe(false);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });
});
