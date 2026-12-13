import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSupabase } from './stubs/fake-supabase';

const ADMIN = '00000000-0000-4000-8000-0000000000a1';
const NEW_OWNER = '00000000-0000-4000-8000-0000000000b2';
const QUOTE = '00000000-0006-4000-8000-000000000001';
const NEWS = '00000000-0007-4000-8000-000000000001';

let isAdmin = true;
const fake = new FakeSupabase();
const inviteUserByEmail = vi.fn(async (email: string) => ({ data: { user: { id: NEW_OWNER, email } }, error: null }));
const republishAll = vi.fn(async () => [
  { mosqueId: 'm1', name: 'Masjid Al-Ikhlas', ok: true, version: 4 },
  {
    mosqueId: 'm2',
    name: 'Masjid Nurul Huda',
    ok: false,
    issues: [{ path: 'publish', message: { id: 'Layar belum bisa dihubungi.', en: 'Screens unreachable.' } }],
  },
]);
const publishAfterSave = vi.fn(async () => ({ ok: true as const, version: 1 }));

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client() }));
vi.mock('@/lib/supabase/service', () => ({
  serviceClient: () => ({ auth: { admin: { inviteUserByEmail, listUsers: async () => ({ data: { users: [] }, error: null }) } } }),
}));
vi.mock('@/lib/access', () => ({
  requireUser: vi.fn(async () => ({ id: ADMIN })),
  isPlatformAdmin: vi.fn(async () => isAdmin),
}));
vi.mock('@/lib/republish', () => ({ republishAll: (...a: unknown[]) => republishAll(...(a as [])) }));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...(a as [])) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'localhost:3000' }) }));

const a = await import('@/lib/admin/actions');

const mosqueInput = {
  name: 'Masjid Uji',
  place: 'Depok, Jawa Barat',
  lat: '-6.4025',
  lng: '106.7942',
  timezone: 'Asia/Jakarta',
  ownerEmail: 'pengurus-uji@masjid.test',
};
const quoteDraft = { kind: 'verse', ar: '', text_id: 'Sesungguhnya bersama kesulitan ada kemudahan.', text_en: '', ref_id: 'QS. Al-Insyirah 94:6', ref_en: '', active: true };

beforeEach(() => {
  isAdmin = true;
  fake.ops = [];
  fake.guard = () => null;
  fake.tables = { mosques: [], screens: [], mosque_members: [], quotes: [{ id: QUOTE, mosque_id: null, text_id: 'Lama' }], news: [{ id: NEWS, text_id: 'Lama' }] };
  for (const f of [inviteUserByEmail, republishAll, publishAfterSave]) f.mockClear();
});

describe('Admin Platform actions', () => {
  it('only platform admins: every action is refused for anyone else, before any write', async () => {
    isAdmin = false;
    const results = [
      await a.createMosque(mosqueInput),
      await a.savePlatformQuote({ draft: quoteDraft }),
      await a.deletePlatformQuote({ id: QUOTE }),
      await a.saveNews({ draft: { text_id: 'Kabar', text_en: '', from: '', until: '' } }),
      await a.deleteNews({ id: NEWS }),
    ];
    for (const r of results) expect(r.ok).toBe(false);
    expect(fake.ops.filter((o) => o.kind !== 'select')).toEqual([]);
    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(republishAll).not.toHaveBeenCalled();
  });

  it('creates a mosque with a main screen, invites its owner and publishes it', async () => {
    const r = await a.createMosque(mosqueInput);
    expect(r).toMatchObject({ ok: true, message: { id: expect.stringContaining('pengurus-uji@masjid.test') } });
    const m = fake.tables.mosques![0]!;
    expect(m).toMatchObject({ name: 'Masjid Uji', place: 'Depok, Jawa Barat', lat: -6.4025, lng: 106.7942, timezone: 'Asia/Jakarta', lang_primary: 'id', lang_secondary: 'en' });
    expect(fake.tables.screens).toEqual([expect.objectContaining({ mosque_id: m.id, key: 'main' })]);
    expect(inviteUserByEmail).toHaveBeenCalledWith('pengurus-uji@masjid.test', { redirectTo: 'http://localhost:3000/auth/callback' });
    expect(fake.tables.mosque_members).toEqual([expect.objectContaining({ mosque_id: m.id, user_id: NEW_OWNER, role: 'owner' })]);
    expect(publishAfterSave).toHaveBeenCalledWith(m.id, ADMIN);
  });

  it('a failed main-screen insert fails the action and removes the new mosque', async () => {
    fake.guard = (op) => (op.table === 'screens' && op.kind === 'insert' ? { code: '42501', message: 'denied' } : null);
    const r = await a.createMosque(mosqueInput);
    expect(r.ok).toBe(false);
    expect(fake.tables.mosques).toEqual([]);
    expect(inviteUserByEmail).not.toHaveBeenCalled();
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('refuses a mosque with a bad timezone or owner email', async () => {
    expect((await a.createMosque({ ...mosqueInput, timezone: 'Asia/Tokyo' })).ok).toBe(false);
    expect((await a.createMosque({ ...mosqueInput, ownerEmail: 'bukan' })).ok).toBe(false);
    expect((await a.createMosque({ ...mosqueInput, lat: '200' })).ok).toBe(false);
    expect(fake.tables.mosques).toEqual([]);
  });

  it('a platform quote save writes mosque_id null and republishes every mosque, reporting failures per mosque', async () => {
    const r = await a.savePlatformQuote({ draft: quoteDraft });
    expect(fake.tables.quotes!.at(-1)).toMatchObject({ mosque_id: null, kind: 'verse', ref_id: 'QS. Al-Insyirah 94:6' });
    expect(republishAll).toHaveBeenCalledOnce();
    expect(republishAll).toHaveBeenCalledWith(ADMIN);
    expect(r).toEqual({
      ok: true,
      published: 1,
      failures: [{ name: 'Masjid Nurul Huda', issues: [{ path: 'publish', message: { id: 'Layar belum bisa dihubungi.', en: 'Screens unreachable.' } }] }],
    });

    // edits and deletes touch platform quotes only
    expect((await a.savePlatformQuote({ id: QUOTE, draft: { ...quoteDraft, text_id: 'Baru' } })).ok).toBe(true);
    expect(fake.ops.find((o) => o.kind === 'update')!.where).toEqual(expect.arrayContaining([['id', QUOTE], ['mosque_id', null]]));
    expect((await a.deletePlatformQuote({ id: QUOTE })).ok).toBe(true);
    expect(fake.tables.quotes!.some((q) => q.id === QUOTE)).toBe(false);
  });

  it('validates quotes and news before writing', async () => {
    expect((await a.savePlatformQuote({ draft: { ...quoteDraft, text_id: '' } })).ok).toBe(false);
    const bad = await a.saveNews({ draft: { text_id: 'Kabar', text_en: '', from: '2026-12-02T10:00', until: '2026-12-01T10:00' } });
    expect(bad.ok).toBe(false);
    expect((await a.saveNews({ draft: { text_id: '', text_en: '', from: '', until: '' } })).ok).toBe(false);
    expect(fake.ops.filter((o) => o.kind !== 'select')).toEqual([]);
    expect(republishAll).not.toHaveBeenCalled();
  });

  it('saves news with its window in WIB, then republishes', async () => {
    const r = await a.saveNews({ draft: { text_id: 'Pendaftaran haji 2027 dibuka', text_en: '', from: '2026-12-01T08:00', until: '' } });
    expect(r.ok).toBe(true);
    expect(fake.tables.news!.at(-1)).toMatchObject({ text_id: 'Pendaftaran haji 2027 dibuka', publish_from: '2026-12-01T01:00:00.000Z', publish_until: null });
    expect(republishAll).toHaveBeenCalledOnce();
    expect((await a.deleteNews({ id: NEWS })).ok).toBe(true);
  });
});
