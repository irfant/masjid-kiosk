import { describe, expect, it } from 'vitest';
import { parseSnapshot, type LocalText } from '@masjid/core';
import { readFileSync } from 'node:fs';
import { buildSnapshot, SnapshotBuildError } from '../src/snapshot-builder';
import type { MosqueContent } from '../src/types';

const MOSQUE = '11111111-1111-1111-1111-111111111111';
const NOW = new Date('2026-11-23T03:00:00Z'); // Mon 10:00 Jakarta
const theme = JSON.parse(readFileSync(new URL('../../../themes/langit-nusantara.json', import.meta.url), 'utf8'));
const T = '2026-01-01T00:00:00Z';

function content(over: Partial<MosqueContent> = {}): MosqueContent {
  return {
    mosque: {
      id: MOSQUE, name: 'Masjid Al-Ikhlas', place: 'Kebayoran Baru', lat: -6.2441, lng: 106.7991,
      timezone: 'Asia/Jakarta', lang_primary: 'id', lang_secondary: 'en', theme_id: 'langit-nusantara', logo_media_id: null,
    },
    settings: {
      prayer: { method: 'kemenag', adjustments: {}, overrides: [], hijriOffset: 0 },
      iqamah: {
        subuh: { mode: 'after', minutes: 10 }, dzuhur: { mode: 'after', minutes: 10 },
        ashar: { mode: 'after', minutes: 10 }, maghrib: { mode: 'after', minutes: 5 },
        isya: { mode: 'after', minutes: 10 },
      },
      jumuah: { time: '12:00' },
      quiet: { dailyMinutes: 8, jumuahMinutes: 40, tarawihMinutes: 75, special: [] },
    },
    screens: [
      { id: 's1', key: 'main', name_id: 'Aula utama', name_en: 'Main hall' },
      { id: 's2', key: 'women', name_id: 'Ruang muslimah', name_en: '' },
    ],
    sermons: [], classes: [], events: [], announcements: [], quotes: [], news: [], media: [], audio: [],
    theme: { id: 'langit-nusantara', data: theme },
    hidden: [],
    ...over,
  };
}

const ev = (id: string, starts_at: string) => ({ id, starts_at, title_id: `E${id}`, title_en: '', place_id: 'Aula', place_en: '' });
const sermon = (date: string) => ({ id: date, date, title_id: `Khutbah ${date}`, title_en: '', khatib: 'K', imam: 'I' });
const quote = (id: string, mosque_id: string | null, active = true) => ({
  id, mosque_id, kind: 'verse' as const, ar: 'x', text_id: `Q${id}`, text_en: `QE${id}`, ref_id: 'R', ref_en: '', active,
});
const news = (id: string, from: string | null, until: string | null) => ({ id, text_id: `N${id}`, text_en: '', publish_from: from, publish_until: until });
const ann = (id: string, o: Partial<{ starts_at: string | null; ends_at: string | null; screen_keys: string[] | null }> = {}) => ({
  id, text_id: `A${id}`, text_en: '', screen_keys: null, starts_at: null, ends_at: null, ...o,
});

describe('buildSnapshot', () => {
  it('builds a valid snapshot from seed-like content', () => {
    const c = content({
      sermons: [sermon('2026-11-27')],
      classes: [{ id: 'c', day: 1, slot_id: "Ba'da Maghrib", slot_en: '', title_id: 'Tafsir', title_en: 'Tafsir EN', teacher: 'U', active: true }],
      events: [ev('1', '2026-12-06T01:00:00+00:00')],
      announcements: [ann('1'), ann('2', { screen_keys: ['women'] })],
      quotes: [quote('1', MOSQUE)],
    });
    const s = buildSnapshot(c, 7, NOW);
    expect(() => parseSnapshot(s)).not.toThrow();
    expect(s.version).toBe(7);
    expect(s.mosque.name).toBe('Masjid Al-Ikhlas');
    expect(s.mosque.timezone).toBe('Asia/Jakarta');
    expect(s.mosque.id).toBe(MOSQUE);
    expect(s.languages).toEqual({ primary: 'id', secondary: 'en' });
    expect(s.screens).toEqual([
      { id: 'main', name: { id: 'Aula utama', en: 'Main hall' } },
      { id: 'women', name: { id: 'Ruang muslimah', en: 'Ruang muslimah' } },
    ]);
    expect(s.content.classes[0]!.title).toEqual({ id: 'Tafsir', en: 'Tafsir EN' });
    expect(s.content.classes[0]!.slot).toEqual({ id: "Ba'da Maghrib", en: "Ba'da Maghrib" });
    expect(s.content.announcements[0]!.screens).toBe('all');
    expect(s.content.announcements[1]!.screens).toEqual(['women']);
    expect(s.theme.id).toBe('langit-nusantara');
  });

  it('drops past events and keeps announcement windows', () => {
    const c = content({
      events: [
        ev('old', '2026-11-20T01:00:00Z'),
        ev('yesterday-ish', '2026-11-22T05:00:00Z'), // within 1 day of now
        ev('later', '2026-12-01T01:00:00Z'),
        ev('soon', '2026-11-24T01:00:00Z'),
      ],
      announcements: [
        ann('ended', { ends_at: '2026-11-22T00:00:00Z' }),
        ann('open', { starts_at: '2026-11-20T00:00:00Z', ends_at: '2026-11-25T00:00:00+07:00' }),
        ann('future', { starts_at: '2026-11-30T00:00:00Z' }),
      ],
    });
    const s = buildSnapshot(c, 1, NOW);
    expect(s.content.events.map((e) => e.title.id)).toEqual(['Eyesterday-ish', 'Esoon', 'Elater']);
    const texts = s.content.announcements.map((a) => a.text.id);
    expect(texts).toEqual(['Aopen', 'Afuture']);
    expect(s.content.announcements[0]).toMatchObject({ from: '2026-11-20T00:00:00.000Z', until: '2026-11-24T17:00:00.000Z' });
    expect(() => parseSnapshot(s)).not.toThrow();
  });

  it('keeps at most 8 events', () => {
    const events = Array.from({ length: 12 }, (_, i) => ev(String(i), `2026-12-${String(i + 1).padStart(2, '0')}T01:00:00Z`));
    expect(buildSnapshot(content({ events }), 1, NOW).content.events).toHaveLength(8);
  });

  it('picks next sermon then recent', () => {
    const pick = (dates: string[], now = NOW) =>
      buildSnapshot(content({ sermons: dates.map(sermon) }), 1, now).content.sermon?.date;
    // Mon 2026-11-23: next on/after today wins, even over a recent one
    expect(pick(['2026-11-20', '2026-11-27', '2026-12-04'])).toBe('2026-11-27');
    // Sermon dated today (mosque-local) counts as upcoming: 2026-11-22T20:00Z is already Nov 23 in Jakarta
    expect(pick(['2026-11-23', '2026-11-16'], new Date('2026-11-22T20:00:00Z'))).toBe('2026-11-23');
    // none upcoming: most recent within 6 days
    expect(pick(['2026-11-10', '2026-11-18', '2026-11-20'])).toBe('2026-11-20');
    // 6 days ago still counts, 7 does not
    expect(pick(['2026-11-17'])).toBe('2026-11-17');
    expect(pick(['2026-11-16'])).toBeUndefined();
    expect(pick([])).toBeUndefined();
  });

  it('hidden platform quotes and news are excluded', () => {
    const c = content({
      quotes: [
        quote('own', MOSQUE),
        quote('own-off', MOSQUE, false),
        quote('p1', null),
        quote('p2', null),
        quote('p-off', null, false),
        quote('other', '22222222-2222-2222-2222-222222222222'),
      ],
      news: [
        news('a', null, null),
        news('hidden', null, null),
        news('expired', null, '2026-11-22T00:00:00Z'),
        news('future', '2026-11-30T00:00:00Z', null),
        news('window', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z'),
      ],
      hidden: [
        { item_type: 'quote', item_id: 'p2' },
        { item_type: 'news', item_id: 'hidden' },
        { item_type: 'media', item_id: 'p1' }, // different type must not hide quote p1
      ],
    });
    const s = buildSnapshot(c, 1, NOW);
    expect(s.content.quotes.map((q) => q.text.id).sort()).toEqual(['Qown', 'Qp1']);
    expect(s.content.news.map((n) => n.text.id).sort()).toEqual(['Na', 'Nwindow']);
    expect(s.content.news.find((n) => n.text.id === 'Nwindow')).toMatchObject({ from: '2026-11-01T00:00:00.000Z', until: '2026-12-01T00:00:00.000Z' });
    expect(s.content.news.find((n) => n.text.id === 'Na')).not.toHaveProperty('from');
  });

  it('media files are named by sha256, in rotation order', () => {
    const sha = (c: string) => c.repeat(64);
    const m = (id: string, sha256: string, ext: string, sort: number, o: object = {}) => ({
      id, mosque_id: MOSQUE, kind: ext === 'mp4' ? ('video' as const) : ('image' as const), sha256, ext, bytes: 10,
      name: `Name ${id}`, place_id: 'Jakarta', place_en: '', credit: 'C', licence: 'L', in_rotation: true, sort, variant_of: null, duration_s: null, ...o,
    });
    const c = content({
      media: [
        m('b', sha('b'), 'mp4', 2),
        m('a', sha('a'), 'jpg', 1),
        m('off', sha('c'), 'png', 0, { in_rotation: false }),
        m('plat', sha('d'), 'jpg', 3, { mosque_id: null }),
        m('plat-hidden', sha('e'), 'jpg', 4, { mosque_id: null }),
      ],
      hidden: [{ item_type: 'media', item_id: 'plat-hidden' }],
    });
    const s = buildSnapshot(c, 1, NOW);
    expect(s.content.photos).toEqual([
      { file: `${sha('a')}.jpg`, kind: 'image', name: 'Name a', place: { id: 'Jakarta', en: 'Jakarta' }, credit: 'C', licence: 'L' },
      { file: `${sha('b')}.mp4`, kind: 'video', name: 'Name b', place: { id: 'Jakarta', en: 'Jakarta' }, credit: 'C', licence: 'L' },
      { file: `${sha('d')}.jpg`, kind: 'image', name: 'Name plat', place: { id: 'Jakarta', en: 'Jakarta' }, credit: 'C', licence: 'L' },
    ]);
  });

  it('builder sets phone variant on video photos', () => {
    const sha = (c: string) => c.repeat(64);
    const m = (id: string, kind: 'image' | 'video' | 'audio', sha256: string, ext: string, o: object = {}) => ({
      id, mosque_id: MOSQUE, kind, sha256, ext, bytes: 10, name: id, place_id: '', place_en: '', credit: '', licence: '',
      in_rotation: true, sort: 0, variant_of: null, duration_s: null, ...o,
    });
    const s = buildSnapshot(
      content({
        media: [
          m('clip', 'video', sha('a'), 'mp4'),
          m('clip-phone', 'video', sha('b'), 'mp4', { in_rotation: false, variant_of: 'clip' }),
          m('plain', 'video', sha('c'), 'mp4', { sort: 1 }),
          m('pic', 'image', sha('d'), 'jpg', { sort: 2 }),
        ],
      }),
      1,
      NOW,
    );
    expect(s.content.photos.map((p) => [p.file, p.phone])).toEqual([
      [`${sha('a')}.mp4`, `${sha('b')}.mp4`],
      [`${sha('c')}.mp4`, undefined],
      [`${sha('d')}.jpg`, undefined],
    ]);
  });

  it('builder emits audio newest first and includes their files in media', () => {
    const media = (id: string, sha: string, o: object = {}) => ({
      id, mosque_id: MOSQUE, kind: 'audio' as const, sha256: sha.repeat(64), ext: 'mp3', bytes: 1234, name: id, place_id: '', place_en: '',
      credit: '', licence: '', in_rotation: false, sort: 0, variant_of: null, duration_s: null, ...o,
    });
    const item = (id: string, sha: string, date: string | null, created_at: string, o: object = {}) => ({
      id, media_id: id, kind: 'class' as const, title_id: `Judul ${id}`, title_en: '', speaker: 'Ust. A', date, created_at, media: media(id, sha, o),
    });
    const c = content({
      audio: [
        item('old', 'a', '2026-11-01', '2026-11-02T00:00:00Z'),
        item('undated', 'b', null, '2026-11-20T00:00:00Z'),
        item('new-late', 'c', '2026-11-20', '2026-11-21T00:00:00Z', { duration_s: 600 }),
        item('new-early', 'd', '2026-11-20', '2026-11-20T00:00:00Z'),
        item('tie-a', 'e', '2026-11-10', '2026-11-10T00:00:00Z'),
        item('tie-b', 'f', '2026-11-10', '2026-11-10T00:00:00Z'),
      ],
    });
    const s = buildSnapshot(c, 1, NOW);
    expect(s.content.audio.map((a) => a.file)).toEqual(['c', 'd', 'f', 'e', 'a', 'b'].map((x) => `${x.repeat(64)}.mp3`));
    expect(s.content.audio[0]).toEqual({
      file: `${'c'.repeat(64)}.mp3`, title: { id: 'Judul new-late', en: 'Judul new-late' }, speaker: 'Ust. A',
      date: '2026-11-20', kind: 'class', durationS: 600, bytes: 1234,
    });
    expect(s.content.audio[5]).not.toHaveProperty('date'); // undated last; equal dates and times fall back to id, descending
    // never in the TV's photo rotation
    expect(s.content.photos).toEqual([]);
  });

  it('builder emits at most 200 recordings', () => {
    const audio = Array.from({ length: 205 }, (_, i) => {
      const id = `a${i}`;
      return {
        id, media_id: id, kind: 'sermon' as const, title_id: id, title_en: '', speaker: '', date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, created_at: T,
        media: { id, mosque_id: MOSQUE, kind: 'audio' as const, sha256: String(i).padStart(64, '0'), ext: 'm4a', bytes: 1, name: id, place_id: '', place_en: '', credit: '', licence: '', in_rotation: false, sort: 0, variant_of: null, duration_s: null },
      };
    });
    expect(buildSnapshot(content({ audio }), 1, NOW).content.audio).toHaveLength(200);
  });

  it('snapshot never contains network settings', () => {
    // The builder has no access to mosque_network; the serialized snapshot must not carry the
    // hotspot name or password even if a caller smuggled them into the content object.
    const c = content() as MosqueContent & { network?: unknown };
    c.network = { ssid: 'Masjid Rahasia – Info', password: 'sandi-wifi-rahasia-9' };
    (c.settings as Record<string, unknown>).network = c.network;
    const text = JSON.stringify(buildSnapshot(c, 1, NOW));
    expect(text).not.toContain('sandi-wifi-rahasia-9');
    expect(text).not.toContain('Masjid Rahasia');
    expect(text).not.toMatch(/ssid|password/i);
  });

  it('carries the logo file when the mosque has one', () => {
    const c = content({
      media: [{ id: 'logo', mosque_id: MOSQUE, kind: 'image', sha256: 'f'.repeat(64), ext: 'png', bytes: 5, name: '', place_id: '', place_en: '', credit: '', licence: '', in_rotation: false, sort: 0, variant_of: null, duration_s: null }],
    });
    c.mosque.logo_media_id = 'logo';
    expect(buildSnapshot(c, 1, NOW).mosque.logo).toBe(`${'f'.repeat(64)}.png`);
  });

  it('invalid settings produce SnapshotBuildError with an Indonesian message', () => {
    const c = content();
    (c.settings.iqamah as any).isya = { mode: 'fixed', time: '25:00' };
    let err: unknown;
    try { buildSnapshot(c, 1, NOW); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(SnapshotBuildError);
    const issue = (err as SnapshotBuildError).issues.find((i) => i.path === 'iqamah.isya')!;
    expect(issue).toBeDefined();
    const msg: LocalText = issue.message;
    expect(msg.id).toBe('Waktu iqamah Isya harus berformat JJ:MM, misalnya 19:30.');
    expect(msg.en).toBe('Isha iqamah time must be HH:MM, e.g. 19:30.');
  });

  it('unknown zod paths get a generic message naming the path', () => {
    const c = content();
    c.screens[0]!.key = ''; // screen id must be non-empty: no dedicated message
    try { buildSnapshot(c, 1, NOW); expect.unreachable(); } catch (e) {
      const issue = (e as SnapshotBuildError).issues[0]!;
      expect(issue.message.id).toContain('Layar');
      expect(issue.message.id).not.toContain('screens.');
      expect(issue.message.en).not.toContain('screens.');
    }
  });

  it('maps video-file, bare-section and unknown issues to plain messages', () => {
    const c = content({
      media: [{ id: 'v', mosque_id: MOSQUE, kind: 'video', sha256: 'a'.repeat(64), ext: 'jpg', bytes: 1, name: '', place_id: '', place_en: '', credit: '', licence: '', in_rotation: true, sort: 0, variant_of: null, duration_s: null }],
    });
    delete (c.settings as any).prayer;
    try { buildSnapshot(c, 1, NOW); expect.unreachable(); } catch (e) {
      const issues = (e as SnapshotBuildError).issues;
      expect(issues.find((i) => i.path === 'content.photos')!.message.id).toContain('MP4');
      expect(issues.find((i) => i.path === 'prayer')!.message.id).toBe('Pengaturan jadwal salat belum diisi.');
      for (const i of issues) expect(i.message.id).not.toMatch(/\w\.\w/);
    }
  });

  it('rejects a theme that is not the mosque theme', () => {
    try { buildSnapshot(content({ theme: { id: 'teduh', data: theme } }), 1, NOW); expect.unreachable(); } catch (e) {
      expect((e as SnapshotBuildError).issues.some((i) => i.path === 'theme')).toBe(true);
    }
  });

  it('reports an unknown timezone', () => {
    const c = content();
    c.mosque.timezone = 'Mars/Base';
    try { buildSnapshot(c, 1, NOW); expect.unreachable(); } catch (e) {
      expect((e as SnapshotBuildError).issues.map((i) => i.path)).toContain('mosque.timezone');
    }
  });

  it('theme failing contrast is rejected', () => {
    const bad = structuredClone(theme);
    bad.sky.siang.text = bad.sky.siang.gradient[1];
    try { buildSnapshot(content({ theme: { id: 'langit-nusantara', data: bad } }), 1, NOW); expect.unreachable(); } catch (e) {
      expect(e).toBeInstanceOf(SnapshotBuildError);
      const issue = (e as SnapshotBuildError).issues.find((i) => i.path === 'theme')!;
      expect(issue.message.id.length).toBeGreaterThan(0);
    }
  });

  it('a structurally invalid theme is rejected at path theme', () => {
    try { buildSnapshot(content({ theme: { id: 'x', data: { nope: true } } }), 1, NOW); expect.unreachable(); } catch (e) {
      expect((e as SnapshotBuildError).issues.some((i) => i.path === 'theme')).toBe(true);
    }
  });
});
