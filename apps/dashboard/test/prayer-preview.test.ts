import { computeDay, localDateOf, PRAYER_KEYS, SnapshotSchema } from '@masjid/core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PrayerPreview } from '@/components/prayer-preview';
import { formatTime } from '@/lib/format';
import { buildPreview } from '@/lib/prayer-preview';
import { KEMENAG_DEFAULT_ADJUSTMENTS } from '@masjid/core';
import { KEMENAG_MARGINS, draftFromStored, mergeSettings, validatePrayerDraft } from '@/lib/prayer-settings';
import { prayerInput } from '@/lib/prayer-times';

const MOSQUE = { id: '11111111-1111-4111-8111-111111111111', name: 'Masjid Al-Ikhlas', place: 'Jakarta', lat: -6.2441, lng: 106.7991, timezone: 'Asia/Jakarta' };
const STORED = {
  prayer: { method: 'kemenag', adjustments: {}, overrides: [], hijriOffset: 0 },
  iqamah: {
    subuh: { mode: 'after', minutes: 10 }, dzuhur: { mode: 'after', minutes: 10 }, ashar: { mode: 'after', minutes: 10 },
    maghrib: { mode: 'after', minutes: 5 }, isya: { mode: 'after', minutes: 10 },
  },
  jumuah: { time: '12:00' },
  quiet: { dailyMinutes: 8, jumuahMinutes: 40, tarawihMinutes: 75, special: [] },
};
// Monday 23 November 2026, 10:00 Jakarta
const NOW = new Date('2026-11-23T03:00:00Z');

describe('prayer preview', () => {
  it('matches core computeDay for Jakarta today and tomorrow', () => {
    const input = prayerInput(MOSQUE, STORED)!;
    expect(input).not.toBeNull();
    const preview = buildPreview(input, NOW);
    const shape = SnapshotSchema.shape;
    const direct = {
      mosque: shape.mosque.parse(MOSQUE), prayer: shape.prayer.parse(STORED.prayer),
      iqamah: shape.iqamah.parse(STORED.iqamah), jumuah: shape.jumuah.parse(STORED.jumuah),
    };
    const today = localDateOf(NOW, 'Asia/Jakarta');
    expect(preview.today.date).toBe('2026-11-23');
    expect(preview.tomorrow.date).toBe('2026-11-24');
    for (const [day, date] of [[preview.today, today], [preview.tomorrow, '2026-11-24']] as const) {
      const want = computeDay(direct, date);
      for (const row of day.rows) {
        expect(row.adhan, `${date} ${row.key}`).toBe(formatTime(want.adhan[row.key], 'Asia/Jakarta'));
        if (row.key !== 'terbit') expect(row.iqamah).toBe(formatTime(want.iqamah[row.key], 'Asia/Jakarta'));
        else expect(row.iqamah).toBeNull();
      }
      expect(day.rows.map((r) => r.key)).toEqual([...PRAYER_KEYS]);
    }
  });

  it('shows Maghrib iqamah = adhan + 7 minutes after the manager sets 7', () => {
    const draft = draftFromStored(STORED);
    draft.iqamah.maghrib = { mode: 'after', minutes: '7', time: '' };
    const v = validatePrayerDraft(draft);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const merged = mergeSettings(STORED, v.value);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    const preview = buildPreview(prayerInput(MOSQUE, merged.row)!, NOW);
    const row = preview.today.rows.find((r) => r.key === 'maghrib')!;
    const add = (hm: string, m: number) => {
      const t = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) + m;
      return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    };
    expect(row.iqamah).toBe(add(row.adhan, 7));
  });

  it('the dashboard uses core\'s own Kemenag margins (no copy)', () => {
    expect(KEMENAG_MARGINS).toBe(KEMENAG_DEFAULT_ADJUSTMENTS);
  });

  it('KEMENAG_MARGINS equal the margins core applies when nothing is stored', () => {
    const base = prayerInput(MOSQUE, STORED)!;
    const explicit = prayerInput(MOSQUE, { ...STORED, prayer: { ...STORED.prayer, adjustments: { ...KEMENAG_MARGINS } } })!;
    const a = computeDay(base, '2026-11-23');
    const b = computeDay(explicit, '2026-11-23');
    for (const k of PRAYER_KEYS) expect(b.adhan[k].getTime(), k).toBe(a.adhan[k].getTime());
    // and a stored value replaces (not adds to) the margin: +0 moves Subuh earlier by the 2-minute margin
    const zero = prayerInput(MOSQUE, { ...STORED, prayer: { ...STORED.prayer, adjustments: { subuh: 0 } } })!;
    expect(a.adhan.subuh.getTime() - computeDay(zero, '2026-11-23').adhan.subuh.getTime()).toBe(2 * 60_000);
  });
});

describe('Jumu\'ah tag in the preview', () => {
  const render = (mosque: typeof MOSQUE, nowIso: string) =>
    renderToStaticMarkup(
      createElement(PrayerPreview, {
        lang: 'id',
        mosque,
        settings: STORED,
        hijriOffset: 0,
        initialNow: new Date(nowIso).getTime(),
      }),
    );
  /** Per-cell markup of the Dzuhur row: [adhan today, iqamah today, adhan tomorrow, iqamah tomorrow]. */
  const dzuhurCells = (html: string) => {
    const row = /<tr[^>]*data-prayer="dzuhur"[\s\S]*?<\/tr>/.exec(html)![0];
    expect(row).toContain('>Dzuhur<'); // the row header stays Dzuhur
    return row.split('<td').slice(1);
  };
  const tagged = (cells: string[]) => cells.map((c) => c.includes('>Jumat<'));
  const WITA = { ...MOSQUE, timezone: 'Asia/Makassar' };

  it.each([
    ['WIB Thursday', MOSQUE, '2026-11-26T03:00:00Z', [false, false, false, true]],
    ['WIB Friday', MOSQUE, '2026-11-27T03:00:00Z', [false, true, false, false]],
    ['WIB Saturday', MOSQUE, '2026-11-28T03:00:00Z', [false, false, false, false]],
    ['WITA Thursday', WITA, '2026-11-26T03:00:00Z', [false, false, false, true]],
    ['WITA Friday', WITA, '2026-11-27T03:00:00Z', [false, true, false, false]],
    ['WITA is already Friday while it is Thursday evening UTC', WITA, '2026-11-26T17:30:00Z', [false, true, false, false]],
    ['WITA still Saturday while it is Friday night UTC', WITA, '2026-11-27T17:30:00Z', [false, false, false, false]],
  ] as const)('%s', (_n, mosque, now, want) => {
    expect(tagged(dzuhurCells(render(mosque, now)))).toEqual([...want]);
  });

  it('computes Friday\'s Dzuhur iqamah as the Jumu\'ah time', () => {
    const input = prayerInput(MOSQUE, STORED)!;
    const fri = buildPreview(input, new Date('2026-11-27T03:00:00Z'));
    expect(fri.today.isFriday).toBe(true);
    expect(fri.today.rows.find((r) => r.key === 'dzuhur')!.iqamah).toBe('12:00');
    expect(fri.tomorrow.isFriday).toBe(false);
  });
});
