import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleContent } from '../../../packages/cloud/test/fixtures';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const USER = '00000000-0000-4000-8000-0000000000a2';
const ROW_ID = '11111111-0002-4000-8000-000000000001';
const OTHER_MOSQUE_SERMON = '22222222-0002-4000-8000-000000000001';
const PLATFORM_QUOTE = '00000000-0006-4000-8000-000000000001';

type Row = Record<string, unknown>;
type Op = { table: string; kind: 'insert' | 'update' | 'delete' | 'upsert'; payload: Row | null; where: [string, unknown][] };
const db = {
  tz: 'Asia/Jakarta' as string | null,
  screens: [{ key: 'main' }, { key: 'women' }],
  quotes: [{ id: PLATFORM_QUOTE, mosque_id: null }] as Row[],
  ops: [] as Op[],
  writable: true,
  hidden: [] as Row[],
  sermons: [] as Row[],
};
const seedSermons = () => [
  { id: ROW_ID, mosque_id: A, title_id: 'Menjaga lisan' },
  { id: OTHER_MOSQUE_SERMON, mosque_id: B, title_id: 'Syukur atas nikmat sehat' },
];
let role: 'owner' | 'editor' | 'admin' = 'editor';
const publishAfterSave = vi.fn();
const revalidatePath = vi.fn();

function client() {
  return {
    from(table: string) {
      let kind: Op['kind'] | null = null;
      let payload: Row | null = null;
      const where: [string, unknown][] = [];
      const q = {
        select: () => q,
        insert: (p: Row) => ((kind = 'insert'), (payload = p), q),
        upsert: (p: Row) => ((kind = 'upsert'), (payload = p), q),
        update: (p: Row) => ((kind = 'update'), (payload = p), q),
        delete: () => ((kind = 'delete'), q),
        eq: (c: string, v: unknown) => (where.push([c, v]), q),
        is: (c: string, v: unknown) => (where.push([c, v]), q),
        maybeSingle: async () => {
          if (table === 'sermons') {
            const hit = db.sermons.find((r) => where.every(([c, v]) => r[c] === v));
            return { data: hit ? { id: hit.id } : null, error: null };
          }
          if (table === 'mosques') return { data: db.tz ? { timezone: db.tz } : null, error: null };
          if (table === 'quotes') {
            const id = where.find(([c]) => c === 'id')?.[1];
            const hit = db.quotes.find((r) => r.id === id);
            const wantsPlatform = where.some(([c, v]) => c === 'mosque_id' && v === null);
            return { data: hit && (!wantsPlatform || hit.mosque_id === null) ? hit : null, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve: (v: unknown) => void) {
          if (kind) {
            db.ops.push({ table, kind, payload, where });
            if (table === 'hidden_platform_items' && db.writable) {
              if (kind === 'upsert' && payload) db.hidden.push(payload);
              if (kind === 'delete') db.hidden = [];
            }
            if (table === 'sermons' && (kind === 'update' || kind === 'delete')) {
              // a stateful stand-in for the table: only rows matching every eq() are touched
              const hit = db.sermons.filter((r) => where.every(([c, v]) => r[c] === v));
              if (db.writable) {
                if (kind === 'update') hit.forEach((r) => Object.assign(r, payload));
                else db.sermons = db.sermons.filter((r) => !hit.includes(r));
              }
              return resolve({ data: db.writable ? hit.map((r) => ({ id: r.id })) : [], error: null });
            }
            return resolve({ data: db.writable ? [{ id: ROW_ID }] : [], error: null });
          }
          if (table === 'screens') return resolve({ data: db.screens, error: null });
          return resolve({ data: [], error: null });
        },
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }));
vi.mock('@/lib/access', () => ({
  requireMember: vi.fn(async () => ({ user: { id: USER }, role })),
  canManage: (r: string) => r === 'owner' || r === 'admin',
}));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

const { saveContent, deleteContent, setPlatformQuoteHidden } = await import('@/lib/content/actions');
const { parseDraft, CONTENT_TABLES } = await import('@/lib/content/schema');
const { visibility, visibilityMap } = await import('@/lib/content/visibility');
const { orderContent } = await import('@/lib/content/order');
const { buildSnapshot } = await import('@masjid/cloud');

const ctx = { tz: 'Asia/Jakarta', screenKeys: ['main', 'women'] };

const VALID: Record<string, Row> = {
  sermons: { date: '2026-12-04', title_id: 'Keutamaan sedekah', title_en: '', khatib: 'Ust. A', imam: '' },
  classes: { day: '1', slot_id: "Ba'da Maghrib", slot_en: '', title_id: 'Tafsir', title_en: '', teacher: '', active: true },
  events: { starts: '2026-12-06T08:00', title_id: 'Santunan', title_en: '', place_id: 'Aula', place_en: '' },
  announcements: { text_id: 'Mohon tenang', text_en: '', allScreens: true, screens: [], starts: '', ends: '' },
  quotes: { kind: 'verse', ar: 'أَلَا بِذِكْرِ اللَّهِ', text_id: 'Ingatlah Allah', text_en: '', ref_id: 'QS. Ar-Ra’d 13:28', ref_en: '', active: true },
};
const MISSING: Record<string, string[]> = {
  sermons: ['title_id'], classes: ['title_id', 'slot_id'], events: ['title_id'], announcements: ['text_id'], quotes: ['text_id', 'ref_id'],
};

beforeEach(() => {
  db.tz = 'Asia/Jakarta';
  db.screens = [{ key: 'main' }, { key: 'women' }];
  db.ops = [];
  db.writable = true;
  db.hidden = [];
  db.sermons = seedSermons();
  role = 'editor';
  publishAfterSave.mockReset();
  revalidatePath.mockReset();
  publishAfterSave.mockResolvedValue({ ok: true, version: 9 });
});

describe('content schemas', () => {
  it.each(CONTENT_TABLES)('%s accepts a complete draft', (table) => {
    expect(parseDraft(table, VALID[table], ctx).ok).toBe(true);
  });

  it.each(CONTENT_TABLES)('%s schema rejects missing Indonesian text', (table) => {
    for (const key of MISSING[table]!) {
      for (const blank of ['', '   ', undefined]) {
        const r = parseDraft(table, { ...VALID[table], [key]: blank }, ctx);
        expect(r.ok, `${table}.${key}=${String(blank)}`).toBe(false);
        if (r.ok) continue;
        const issue = r.issues.find((i) => i.path === `field.${key}`);
        expect(issue?.message.id).toMatch(/wajib diisi/);
        expect(issue?.message.en).toMatch(/required/);
      }
    }
  });

  it('trims text and treats English as optional', () => {
    const r = parseDraft('sermons', { ...VALID.sermons, title_id: '  Keutamaan sedekah  ', title_en: undefined }, ctx);
    expect(r.ok && r.row).toMatchObject({ title_id: 'Keutamaan sedekah', title_en: '' });
  });

  it('keeps announcements to 160 characters and Arabic to 300', () => {
    const long = parseDraft('announcements', { ...VALID.announcements, text_id: 'x'.repeat(161) }, ctx);
    expect(long.ok).toBe(false);
    expect(parseDraft('announcements', { ...VALID.announcements, text_id: 'x'.repeat(160) }, ctx).ok).toBe(true);
    expect(parseDraft('quotes', { ...VALID.quotes, ar: 'ب'.repeat(301) }, ctx).ok).toBe(false);
  });

  it('rejects a date that does not exist and a day outside 0-6', () => {
    expect(parseDraft('sermons', { ...VALID.sermons, date: '2026-02-31' }, ctx).ok).toBe(false);
    expect(parseDraft('classes', { ...VALID.classes, day: '7' }, ctx).ok).toBe(false);
  });

  it('announcement end before start is rejected', () => {
    const r = parseDraft('announcements', { ...VALID.announcements, starts: '2026-12-05T10:00', ends: '2026-12-05T09:00' }, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toEqual([{ path: 'field.ends', message: expect.objectContaining({ id: expect.stringMatching(/setelah/) }) }]);
    // the same time is not "after" either
    expect(parseDraft('announcements', { ...VALID.announcements, starts: '2026-12-05T10:00', ends: '2026-12-05T10:00' }, ctx).ok).toBe(false);
    expect(parseDraft('announcements', { ...VALID.announcements, starts: '2026-12-05T10:00', ends: '2026-12-05T10:01' }, ctx).ok).toBe(true);
  });

  it('announcement targets: all screens means null; otherwise known screens only', () => {
    const all = parseDraft('announcements', VALID.announcements, ctx);
    expect(all.ok && all.row.screen_keys).toBeNull();
    const some = parseDraft('announcements', { ...VALID.announcements, allScreens: false, screens: ['women'] }, ctx);
    expect(some.ok && some.row.screen_keys).toEqual(['women']);
    expect(parseDraft('announcements', { ...VALID.announcements, allScreens: false, screens: [] }, ctx).ok).toBe(false);
    expect(parseDraft('announcements', { ...VALID.announcements, allScreens: false, screens: ['elsewhere'] }, ctx).ok).toBe(false);
  });

  it('times are read in the mosque zone', () => {
    const wib = parseDraft('events', VALID.events, ctx);
    const wit = parseDraft('events', VALID.events, { ...ctx, tz: 'Asia/Jayapura' });
    expect(wib.ok && wib.row.starts_at).toBe('2026-12-06T01:00:00.000Z');
    expect(wit.ok && wit.row.starts_at).toBe('2026-12-05T23:00:00.000Z');
  });
});

describe('saveContent', () => {
  it('inserts into the mosque, then publishes, and returns the new version', async () => {
    const r = await saveContent('sermons', A, { draft: VALID.sermons });
    expect(r).toEqual({ ok: true, version: 9 });
    expect(db.ops).toEqual([
      { table: 'sermons', kind: 'insert', payload: { date: '2026-12-04', title_id: 'Keutamaan sedekah', title_en: '', khatib: 'Ust. A', imam: '', mosque_id: A }, where: [] },
    ]);
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
  });

  it('updates by id inside the mosque only, and never rewrites mosque_id', async () => {
    await saveContent('sermons', A, { id: ROW_ID, draft: { ...VALID.sermons, mosque_id: B } });
    expect(db.ops).toHaveLength(1);
    expect(db.ops[0]).toMatchObject({ kind: 'update', where: [['id', ROW_ID], ['mosque_id', A]] });
    expect(db.ops[0]!.payload).not.toHaveProperty('mosque_id');
  });

  it('an event title of only spaces is refused in Indonesian, writing and publishing nothing', async () => {
    const r = await saveContent('events', A, { draft: { ...VALID.events, title_id: '   ' } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.saved).toBe(false);
      expect(r.issues[0]).toMatchObject({ path: 'field.title_id', message: { id: 'Judul wajib diisi.' } });
    }
    expect(db.ops).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('refuses a screen the mosque does not have', async () => {
    const r = await saveContent('announcements', A, { draft: { ...VALID.announcements, allScreens: false, screens: ['x'] } });
    expect(r.ok).toBe(false);
    expect(db.ops).toEqual([]);
  });

  it('zero rows written (RLS) is NOT_SAVED and publishes nothing', async () => {
    db.writable = false;
    const r = await saveContent('sermons', A, { draft: VALID.sermons });
    expect(r).toMatchObject({ ok: false, saved: false });
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('an update denied for an existing row is NOT_SAVED, not "gone"', async () => {
    db.writable = false; // RLS refuses the write; the row is still there
    const r = await saveContent('sermons', A, { id: ROW_ID, draft: VALID.sermons });
    expect(r).toMatchObject({ ok: false, saved: false });
    if (!r.ok) expect(r.issues[0]!.message.id).toMatch(/belum tersimpan/);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('updating an id that no longer exists says the item is gone, and publishes nothing', async () => {
    db.sermons = [];
    const r = await saveContent('sermons', A, { id: ROW_ID, draft: VALID.sermons });
    expect(r).toMatchObject({ ok: false, saved: false });
    if (!r.ok) expect(r.issues[0]!.message.id).toMatch(/sudah tidak ada/);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it("another mosque's real row id cannot be changed or deleted through this mosque", async () => {
    const before = structuredClone(db.sermons);
    const saved = await saveContent('sermons', A, { id: OTHER_MOSQUE_SERMON, draft: { ...VALID.sermons, title_id: 'Diubah' } });
    expect(saved).toMatchObject({ ok: false, saved: false });
    const removed = await deleteContent('sermons', A, OTHER_MOSQUE_SERMON);
    expect(removed).toMatchObject({ ok: false, saved: false });
    expect(db.sermons).toEqual(before); // untouched
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('a publish failure comes back as saved-but-not-sent', async () => {
    publishAfterSave.mockResolvedValue({ ok: false, issues: [{ path: 'content', message: { id: 'x', en: 'x' } }] });
    const r = await saveContent('events', A, { draft: VALID.events });
    expect(r).toMatchObject({ ok: false, saved: true });
  });

  it('validates the untrusted arguments', async () => {
    expect(await saveContent('users' as never, A, { draft: {} })).toMatchObject({ ok: false, saved: false });
    expect(await saveContent('sermons', 'not-a-uuid', { draft: VALID.sermons })).toMatchObject({ ok: false, saved: false });
    expect(await saveContent('sermons', A, { id: 'x', draft: VALID.sermons })).toMatchObject({ ok: false, saved: false });
    expect(await saveContent('sermons', A, null as never)).toMatchObject({ ok: false, saved: false });
    expect(db.ops).toEqual([]);
  });

  it('works for owners and platform admins too', async () => {
    for (role of ['owner', 'admin'] as const) {
      expect((await saveContent('classes', A, { draft: VALID.classes })).ok).toBe(true);
    }
  });
});

describe('deleteContent', () => {
  it('deletes within the mosque and publishes', async () => {
    const r = await deleteContent('events', A, ROW_ID);
    expect(r.ok).toBe(true);
    expect(db.ops).toEqual([{ table: 'events', kind: 'delete', payload: null, where: [['id', ROW_ID], ['mosque_id', A]] }]);
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
  });

  it('a row that is already gone is not published again', async () => {
    db.writable = false;
    expect(await deleteContent('events', A, ROW_ID)).toMatchObject({ ok: false, saved: false });
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('refuses bad ids and unknown tables', async () => {
    expect((await deleteContent('events', A, 'nope')).ok).toBe(false);
    expect((await deleteContent('news' as never, A, ROW_ID)).ok).toBe(false);
    expect(db.ops).toEqual([]);
  });
});

describe('platform quotes', () => {
  const NOW = new Date('2026-11-23T03:00:00Z');
  const quotesInSnapshot = () => {
    const content = sampleContent(A, {
      quotes: [{ id: PLATFORM_QUOTE, mosque_id: null, kind: 'verse', ar: '', text_id: 'Ingatlah Allah', text_en: '', ref_id: 'QS', ref_en: '', active: true }],
      hidden: db.hidden.map((h) => ({ item_type: h.item_type as 'quote', item_id: h.item_id as string })),
    });
    return buildSnapshot(content, 1, NOW).content.quotes;
  };

  it('hiding a platform quote removes it from the next snapshot, and showing it again brings it back', async () => {
    expect(quotesInSnapshot()).toHaveLength(1);
    const hide = await setPlatformQuoteHidden(A, PLATFORM_QUOTE, true);
    expect(hide.ok).toBe(true);
    expect(db.ops[0]).toMatchObject({ table: 'hidden_platform_items', kind: 'upsert', payload: { mosque_id: A, item_type: 'quote', item_id: PLATFORM_QUOTE } });
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
    expect(quotesInSnapshot()).toHaveLength(0);

    const show = await setPlatformQuoteHidden(A, PLATFORM_QUOTE, false);
    expect(show.ok).toBe(true);
    expect(db.ops[1]).toMatchObject({ table: 'hidden_platform_items', kind: 'delete', where: [['mosque_id', A], ['item_type', 'quote'], ['item_id', PLATFORM_QUOTE]] });
    expect(quotesInSnapshot()).toHaveLength(1);
  });

  it('only a platform quote can be hidden', async () => {
    const r = await setPlatformQuoteHidden(A, '99999999-9999-4999-8999-999999999999', true);
    expect(r).toMatchObject({ ok: false, saved: false });
    expect(db.ops).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });
});

describe('what reaches the screens', () => {
  const now = new Date('2026-11-23T03:00:00Z'); // Monday 10:00 WIB
  const tz = 'Asia/Jakarta';

  it('an event is dropped once it started more than a day ago, like the snapshot builder', () => {
    const base = { id: 'e', title_id: 't', title_en: '', place_id: '', place_en: '' };
    expect(visibility('events', { ...base, starts_at: '2026-11-22T04:00:00Z' }, { now, tz }).shown).toBe(true);
    expect(visibility('events', { ...base, starts_at: '2026-11-22T02:00:00Z' }, { now, tz }).shown).toBe(false);
  });

  it('an ended announcement is hidden, an open-ended one is shown', () => {
    const base = { id: 'a', text_id: 't', text_en: '', screen_keys: null, starts_at: null };
    expect(visibility('announcements', { ...base, ends_at: '2026-11-23T02:00:00Z' }, { now, tz }).shown).toBe(false);
    expect(visibility('announcements', { ...base, ends_at: null }, { now, tz }).shown).toBe(true);
  });

  const sermon = (id: string, date: string) => ({ id, date, title_id: 't', title_en: '', khatib: '', imam: '' });

  it('only the nearest sermon from today on is shown; a later one is "only the nearest"', () => {
    const rows = [sermon('next', '2026-11-27'), sermon('after', '2026-12-04'), sermon('recent', '2026-11-20'), sermon('old', '2026-11-10')]; // today is 2026-11-23
    const m = visibilityMap('sermons', rows, { now, tz });
    expect(m.get('next')).toEqual({ shown: true });
    expect(m.get('after')).toEqual({ shown: false, reason: 'vis.sermonLater' });
    expect(m.get('recent')).toEqual({ shown: false, reason: 'vis.sermonPast' });
    expect(m.get('old')).toEqual({ shown: false, reason: 'vis.sermonPast' });
  });

  it('a sermon before today is never "Tampil": the TV hides past sermons (apps/screen tiles.ts)', () => {
    // alone, last Friday's sermon is not on the TV, even though the snapshot may still carry it
    expect(visibility('sermons', sermon('recent', '2026-11-20'), { now, tz })).toEqual({ shown: false, reason: 'vis.sermonPast' });
    // today's sermon (mosque time) is shown
    expect(visibility('sermons', sermon('today', '2026-11-23'), { now, tz }).shown).toBe(true);
  });

  it('an announcement that has not started is scheduled, with its start', () => {
    const v = visibility('announcements', { id: 'a', text_id: 't', starts_at: '2026-11-25T03:00:00Z', ends_at: null }, { now, tz });
    expect(v).toEqual({ shown: false, reason: 'vis.announceNotYet', when: '2026-11-25T03:00:00Z' });
  });

  it('sermons are listed upcoming first (nearest on top), then past ones newest first', () => {
    const rows = [sermon('a', '2026-11-13'), sermon('b', '2026-12-04'), sermon('c', '2026-11-27'), sermon('d', '2026-11-20'), sermon('e', '2026-11-23')];
    expect(orderContent('sermons', rows, { now, tz }).map((r) => r.id)).toEqual(['e', 'c', 'b', 'd', 'a']);
  });

  it('inactive classes and quotes are hidden', () => {
    expect(visibility('classes', { id: 'c', active: false }, { now, tz }).shown).toBe(false);
    expect(visibility('quotes', { id: 'q', active: false }, { now, tz }).shown).toBe(false);
    expect(visibility('quotes', { id: 'q', active: true }, { now, tz }).shown).toBe(true);
  });
});
