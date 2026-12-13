import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const USER = '00000000-0000-4000-8000-0000000000a2';

type Row = Record<string, unknown>;
const db = {
  settings: null as Row | null,
  themes: {} as Record<string, unknown>,
  updates: [] as { table: string; payload: Row; where: [string, unknown][] }[],
  updatable: true,
};
let role: 'owner' | 'editor' | 'admin' = 'owner';
const publishAfterSave = vi.fn();
const updatesWhenPublished: number[] = [];

function client() {
  return {
    from(table: string) {
      let payload: Row | null = null;
      const where: [string, unknown][] = [];
      const q = {
        select: () => q,
        update: (p: Row) => {
          payload = p;
          return q;
        },
        eq: (c: string, v: unknown) => {
          where.push([c, v]);
          return q;
        },
        maybeSingle: async () => {
          if (table === 'mosque_settings') return { data: db.settings, error: null };
          if (table === 'themes') {
            const id = where.find(([c]) => c === 'id')?.[1] as string;
            return { data: id in db.themes ? { id, data: db.themes[id] } : null, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve: (v: unknown) => void) {
          if (payload) db.updates.push({ table, payload, where });
          resolve({ data: db.updatable ? [{ ok: 1 }] : [], error: null });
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
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { savePrayerSettings, saveProfile, chooseTheme } = await import('@/lib/settings-actions');
const { draftFromStored } = await import('@/lib/prayer-settings');
const core = await import('@masjid/core');

const STORED = {
  prayer: { method: 'kemenag', adjustments: {}, overrides: [{ date: '2026-12-01', times: { subuh: '04:00' } }], hijriOffset: 0 },
  iqamah: {
    subuh: { mode: 'after', minutes: 10 }, dzuhur: { mode: 'after', minutes: 10 }, ashar: { mode: 'after', minutes: 10 },
    maghrib: { mode: 'after', minutes: 5 }, isya: { mode: 'after', minutes: 10 },
  },
  jumuah: { time: '12:00' },
  quiet: { dailyMinutes: 8, jumuahMinutes: 40, tarawihMinutes: 75, special: [{ date: '2026-12-02', time: '20:00', minutes: 10, label: { id: 'x', en: 'x' } }] },
};

beforeEach(() => {
  db.settings = structuredClone(STORED);
  db.themes = {};
  db.updates = [];
  db.updatable = true;
  role = 'owner';
  publishAfterSave.mockReset();
  updatesWhenPublished.length = 0;
  publishAfterSave.mockImplementation(async () => {
    updatesWhenPublished.push(db.updates.length);
    return { ok: true, version: 12 };
  });
});

describe('savePrayerSettings', () => {
  it('rejects 25:00 with an Indonesian message, writing and publishing nothing', async () => {
    const draft = draftFromStored(STORED);
    draft.iqamah.maghrib = { mode: 'fixed', minutes: '', time: '25:00' };
    const r = await savePrayerSettings({ mosqueId: A, draft });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.saved).toBe(false);
    expect(r.issues[0]!.path).toBe('iqamah.maghrib');
    expect(r.issues[0]!.message.id).toBe('Waktu iqamah Maghrib harus berformat JJ:MM, misalnya 19:30.');
    expect(r.issues[0]!.message.en).toContain('HH:MM');
    expect(db.updates).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('saving settings publishes a new version', async () => {
    const draft = draftFromStored(STORED);
    draft.iqamah.maghrib = { mode: 'after', minutes: '7', time: '' };
    const r = await savePrayerSettings({ mosqueId: A, draft });
    expect(r).toEqual({ ok: true, version: 12 });
    expect(db.updates).toHaveLength(1);
    const u = db.updates[0]!;
    expect(u.table).toBe('mosque_settings');
    expect(u.where).toEqual([['mosque_id', A]]);
    expect((u.payload.iqamah as Record<string, unknown>).maghrib).toEqual({ mode: 'after', minutes: 7 });
    expect(publishAfterSave).toHaveBeenCalledTimes(1);
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
    expect(updatesWhenPublished).toEqual([1]); // the write had happened before publishing
  });

  it('stores only the adjustments the manager changed and keeps overrides and special quiet times', async () => {
    const draft = draftFromStored(STORED);
    draft.adjustments.subuh = '4';
    await savePrayerSettings({ mosqueId: A, draft });
    const p = db.updates[0]!.payload;
    expect((p.prayer as { adjustments: unknown }).adjustments).toEqual({ subuh: 4 });
    expect((p.prayer as { overrides: unknown[] }).overrides).toHaveLength(1);
    expect((p.quiet as { special: unknown[] }).special).toHaveLength(1);
  });

  it('"back to default" removes the key instead of storing 0', async () => {
    db.settings = structuredClone({ ...STORED, prayer: { ...STORED.prayer, adjustments: { subuh: 4, ashar: 1 } } });
    const draft = draftFromStored(db.settings as typeof STORED);
    expect(draft.adjustments.subuh).toBe('4');
    draft.adjustments.subuh = '';
    await savePrayerSettings({ mosqueId: A, draft });
    expect((db.updates[0]!.payload.prayer as { adjustments: unknown }).adjustments).toEqual({ ashar: 1 });
  });

  it('rejects out-of-range and non-numeric adjustments, delay and quiet values', async () => {
    const draft = draftFromStored(STORED);
    draft.adjustments.dzuhur = '99';
    draft.iqamah.subuh = { mode: 'after', minutes: '-3', time: '' };
    draft.quiet.daily = 'abc';
    const r = await savePrayerSettings({ mosqueId: A, draft });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.path).sort()).toEqual(['iqamah.subuh', 'prayer.adjustments.dzuhur', 'quiet.dailyMinutes']);
    expect(db.updates).toEqual([]);
  });

  it('never trusts the client: garbage input is a validation error, not a crash', async () => {
    const r = await savePrayerSettings({ mosqueId: A, draft: 'nope' });
    expect(r.ok).toBe(false);
    expect(db.updates).toEqual([]);
  });

  it('reports "saved but not sent" with the publish issues when publishing fails', async () => {
    publishAfterSave.mockResolvedValue({ ok: false, issues: [{ path: 'iqamah.maghrib', message: { id: 'gagal', en: 'failed' } }] });
    const r = await savePrayerSettings({ mosqueId: A, draft: draftFromStored(STORED) });
    expect(r).toEqual({ ok: false, saved: true, issues: [{ path: 'iqamah.maghrib', message: { id: 'gagal', en: 'failed' } }] });
  });

  it('does not publish when RLS rejected the write', async () => {
    db.updatable = false;
    const r = await savePrayerSettings({ mosqueId: A, draft: draftFromStored(STORED) });
    expect(r.ok).toBe(false);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('lets an editor save prayer settings', async () => {
    role = 'editor';
    const r = await savePrayerSettings({ mosqueId: A, draft: draftFromStored(STORED) });
    expect(r.ok).toBe(true);
  });
});

const PROFILE = { name: 'Masjid Al-Ikhlas', place: 'Jakarta Selatan', lat: '-6.2441', lng: '106.7991', timezone: 'Asia/Jakarta', langPrimary: 'id', langSecondary: 'en' };

describe('saveProfile', () => {
  it('saves and publishes for an owner', async () => {
    const r = await saveProfile({ mosqueId: A, profile: { ...PROFILE, name: '  Masjid Baru  ', timezone: 'Asia/Makassar', langSecondary: '' } });
    expect(r).toEqual({ ok: true, version: 12 });
    const u = db.updates[0]!;
    expect(u.table).toBe('mosques');
    expect(u.where).toEqual([['id', A]]);
    expect(u.payload).toEqual({ name: 'Masjid Baru', place: 'Jakarta Selatan', lat: -6.2441, lng: 106.7991, timezone: 'Asia/Makassar', lang_primary: 'id', lang_secondary: null });
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
  });

  it('allows a platform admin (owner-level via canManage)', async () => {
    role = 'admin';
    expect((await saveProfile({ mosqueId: A, profile: PROFILE })).ok).toBe(true);
  });

  it('refuses an editor without writing or publishing', async () => {
    role = 'editor';
    const r = await saveProfile({ mosqueId: A, profile: PROFILE });
    expect(r.ok).toBe(false);
    expect(db.updates).toEqual([]);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it.each([
    ['timezone', { timezone: 'Europe/London' }, 'mosque.timezone'],
    ['empty name', { name: '   ' }, 'mosque.name'],
    ['lat out of range', { lat: '95' }, 'mosque.lat'],
    ['lng not a number', { lng: 'x' }, 'mosque.lng'],
    ['same languages', { langSecondary: 'id' }, 'languages'],
    ['unknown language', { langPrimary: 'fr' }, 'languages'],
  ])('rejects %s', async (_n, patch, path) => {
    const r = await saveProfile({ mosqueId: A, profile: { ...PROFILE, ...patch } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.path)).toContain(path);
    expect(db.updates).toEqual([]);
  });

  it('accepts coordinates outside Indonesia (the form only warns)', async () => {
    expect((await saveProfile({ mosqueId: A, profile: { ...PROFILE, lat: '51.5', lng: '-0.12' } })).ok).toBe(true);
  });
});

describe('chooseTheme', () => {
  const GOOD = {
    id: 'langit-nusantara', name: 'Langit Nusantara',
    fonts: { display: 'Bricolage Grotesque', body: 'Plus Jakarta Sans', arabic: 'Noto Naskh Arabic' },
  };

  it('rejects an unknown theme', async () => {
    const r = await chooseTheme({ mosqueId: A, themeId: 'tidak-ada' });
    expect(r.ok).toBe(false);
    expect(db.updates).toEqual([]);
  });

  it('refuses an editor', async () => {
    role = 'editor';
    db.themes['langit-nusantara'] = GOOD;
    const r = await chooseTheme({ mosqueId: A, themeId: 'langit-nusantara' });
    expect(r.ok).toBe(false);
    expect(db.updates).toEqual([]);
  });

  it('refuses a theme that fails the schema or contrast check, and saves a good one then publishes', async () => {
    db.themes['rusak'] = { id: 'rusak' };
    const bad = await chooseTheme({ mosqueId: A, themeId: 'rusak' });
    expect(bad.ok).toBe(false);
    expect(db.updates).toEqual([]);

    // a shipped-quality theme: read the real theme out of the migration is overkill; build a valid one
    const sky = { gradient: ['#1A2152', '#4B4A8A', '#C98C93'], text: '#FFFFFF', muted: 'rgba(255,255,255,.74)', tile: 'rgba(8,12,44,.30)', tileBorder: 'rgba(255,255,255,.14)' };
    const role_ = { bg: '#F4F3EF', fg: '#0F1838', accent: '#7E4520' };
    const valid = {
      ...GOOD,
      sky: { subuh: sky, pagi: sky, siang: sky, ashar: sky, maghrib: sky, isya: sky },
      roles: {
        next: { bg: '#E8A93A', fg: '#0F1838' }, verse: role_, sermon: { bg: '#7E4520', fg: '#F4F3EF', accent: '#F6CF86' },
        agenda: { bg: '#0F1838', fg: '#F4F3EF', accent: '#E8A93A' },
        ticker: { bg: '#0F1838', fg: '#F4F3EF', chipBg: '#E8A93A', chipFg: '#0F1838' },
      },
      pattern: { kind: 'star8', size: 132, opacity: 0.1 }, shape: { radius: 24, heroRadius: 36 }, sun: { day: '#FFE7A3', night: '#E6EBF7' },
    };
    expect(core.ThemeSchema.safeParse(valid).success).toBe(true);
    expect(core.checkThemeContrast(core.ThemeSchema.parse(valid)).ok).toBe(true);
    db.themes['langit-nusantara'] = valid;
    const ok = await chooseTheme({ mosqueId: A, themeId: 'langit-nusantara' });
    expect(ok).toEqual({ ok: true, version: 12 });
    expect(db.updates[0]).toMatchObject({ table: 'mosques', payload: { theme_id: 'langit-nusantara' }, where: [['id', A]] });
  });
});
