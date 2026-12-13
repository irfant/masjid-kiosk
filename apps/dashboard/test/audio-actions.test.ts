import { MemoryObjectStore } from '@masjid/cloud';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSupabase } from './stubs/fake-supabase';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const M1 = '11111111-0009-4000-8000-000000000001';
const M2 = '11111111-0009-4000-8000-000000000002';
const I1 = '11111111-0008-4000-8000-000000000001';
const I2 = '11111111-0008-4000-8000-000000000002';
const SHA = 'd'.repeat(64);

const fake = new FakeSupabase();
const store = { current: new MemoryObjectStore() };
const publishAfterSave = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/access', () => ({ requireMember: async () => ({ user: { id: 'u1' }, role: 'editor' }) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client() }));
vi.mock('@/lib/cloud', () => ({ getCloudDeps: () => ({ store: store.current, buckets: { public: 'masjid-public', private: 'masjid-private' } }) }));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...a) }));

const { saveAudioItem, deleteAudioItem } = await import('@/lib/audio/actions');

const draft = { kind: 'sermon', title_id: 'Khutbah Jumat', title_en: '', speaker: 'Ust. Ahmad', date: '2026-12-04' };
const objectKey = `masjid-private/media/${A}/${SHA}.mp3`;

beforeEach(async () => {
  fake.tables = {
    media: [
      { id: M1, mosque_id: A, kind: 'audio', sha256: SHA, ext: 'mp3' },
      { id: M2, mosque_id: A, kind: 'video', sha256: 'e'.repeat(64), ext: 'mp4' },
      { id: 'other-audio', mosque_id: B, kind: 'audio', sha256: 'f'.repeat(64), ext: 'mp3' },
    ],
    audio_items: [],
  };
  fake.ops = [];
  fake.guard = () => null;
  store.current = new MemoryObjectStore();
  await store.current.put('masjid-private', `media/${A}/${SHA}.mp3`, new Uint8Array(3), 'audio/mpeg');
  publishAfterSave.mockReset().mockResolvedValue({ ok: true, version: 5 });
});

const inserts = () => fake.ops.filter((o) => o.table === 'audio_items' && o.kind === 'insert');

describe('audio actions', () => {
  it('creates an audio item for own mosque', async () => {
    const r = await saveAudioItem(A, { mediaId: M1, draft });
    expect(r).toEqual({ ok: true, version: 5 });
    expect(fake.tables.audio_items).toEqual([
      expect.objectContaining({ mosque_id: A, media_id: M1, kind: 'sermon', title_id: 'Khutbah Jumat', title_en: '', speaker: 'Ust. Ahmad', date: '2026-12-04' }),
    ]);
    expect(publishAfterSave).toHaveBeenCalledTimes(1);
  });

  it("rejects another mosque's media id", async () => {
    const r = await saveAudioItem(A, { mediaId: 'other-audio', draft });
    expect(r).toMatchObject({ ok: false, saved: false });
    if (!r.ok) expect(r.issues[0]!.message.id).toContain('tidak ditemukan');
    expect(inserts()).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('rejects non-audio media', async () => {
    const r = await saveAudioItem(A, { mediaId: M2, draft });
    expect(r).toMatchObject({ ok: false, saved: false });
    if (!r.ok) expect(r.issues[0]!.message.en).toContain('not found');
    expect(inserts()).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('says the same in plain words when the database refuses the media (trigger 23514, foreign key 23503)', async () => {
    for (const code of ['23514', '23503']) {
      fake.guard = (op) => (op.table === 'audio_items' && op.kind === 'insert' ? { code, message: 'raw database text' } : null);
      const r = await saveAudioItem(A, { mediaId: M1, draft });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.issues[0]!.message.id).toContain('tidak ditemukan');
        expect(JSON.stringify(r)).not.toContain('raw database text');
      }
    }
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('refuses an invalid draft before touching the database, naming the field', async () => {
    const r = await saveAudioItem(A, { mediaId: M1, draft: { ...draft, title_id: '  ', date: '2026-02-30' } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toEqual(['field.title_id', 'field.date']);
    expect(fake.ops).toEqual([]);
  });

  it('editing changes the details and never the file', async () => {
    fake.tables.audio_items = [{ id: I1, mosque_id: A, media_id: M1, kind: 'sermon', title_id: 'Lama', title_en: '', speaker: '', date: null }];
    const r = await saveAudioItem(A, { id: I1, mediaId: M2, draft: { ...draft, kind: 'class', title_id: 'Baru' } });
    expect(r.ok).toBe(true);
    expect(fake.tables.audio_items![0]).toMatchObject({ media_id: M1, kind: 'class', title_id: 'Baru' });
  });

  it('an item that is gone is "gone", not saved', async () => {
    const r = await saveAudioItem(A, { id: I1, draft });
    expect(r.ok).toBe(false);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('deleting the last item of a file removes the media row and, once published, the object', async () => {
    fake.tables.audio_items = [{ id: I1, mosque_id: A, media_id: M1, title_id: 'x' }];
    expect(await deleteAudioItem(A, I1)).toEqual({ ok: true, version: 5 });
    expect(fake.tables.audio_items).toEqual([]);
    expect((fake.tables.media ?? []).map((m) => m.id)).toEqual([M2, 'other-audio']);
    expect(store.current.objects.has(objectKey)).toBe(false);
  });

  it('keeps the media row and object while another item uses the file', async () => {
    fake.tables.audio_items = [
      { id: I1, mosque_id: A, media_id: M1, title_id: 'x' },
      { id: I2, mosque_id: A, media_id: M1, title_id: 'y' },
    ];
    expect((await deleteAudioItem(A, I1)).ok).toBe(true);
    expect((fake.tables.media ?? []).some((m) => m.id === M1)).toBe(true);
    expect(store.current.objects.has(objectKey)).toBe(true);
  });

  it('keeps the object when the publish failed (the live snapshot still lists it)', async () => {
    fake.tables.audio_items = [{ id: I1, mosque_id: A, media_id: M1, title_id: 'x' }];
    publishAfterSave.mockResolvedValue({ ok: false, issues: [{ path: 'publish', message: { id: 'x', en: 'y' } }] });
    expect(await deleteAudioItem(A, I1)).toMatchObject({ ok: false, saved: true });
    expect(store.current.objects.has(objectKey)).toBe(true);
  });
});
