import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSnapshot } from '../src/snapshot';
import { PRAYER_KEYS } from '../src/types';
import { computeDay, imsakOf, zonedTimeToInstant } from '../src/prayer';

const load = (rel: string) =>
  JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const sample = parseSnapshot(load('../../../fixtures/sample-snapshot.json'));
const kemenag = load('../../../fixtures/kemenag-jakarta.json') as {
  coordinates: { lat: number; lng: number };
  days: { date: string; source: string; times: Record<string, string> }[];
};

const TZ = 'Asia/Jakarta';
const hm = (d: Date, tz = TZ) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const base = (over: Partial<typeof sample> = {}) => ({
  mosque: { ...sample.mosque, lat: kemenag.coordinates.lat, lng: kemenag.coordinates.lng },
  prayer: sample.prayer,
  iqamah: sample.iqamah,
  jumuah: sample.jumuah,
  ...over,
});
const MIN = 60_000;

describe('computeDay', () => {
  it('matches Kemenag Jakarta within 1 minute (subuh exact)', () => {
    for (const day of kemenag.days) {
      const out = computeDay(base(), day.date);
      for (const k of PRAYER_KEYS) {
        const published = zonedTimeToInstant(day.date, day.times[k]!, TZ);
        const diff = Math.abs(out.adhan[k].getTime() - published.getTime()) / MIN;
        expect(diff, `${day.date} ${k}`).toBeLessThanOrEqual(k === 'subuh' ? 0 : 1);
      }
    }
  });

  it('never earlier than Kemenag for dzuhur ashar maghrib isya', () => {
    for (const day of kemenag.days) {
      const out = computeDay(base(), day.date);
      for (const k of ['dzuhur', 'ashar', 'maghrib', 'isya'] as const) {
        const published = zonedTimeToInstant(day.date, day.times[k]!, TZ);
        expect(out.adhan[k].getTime(), `${day.date} ${k}`).toBeGreaterThanOrEqual(published.getTime());
      }
    }
  });

  it('terbit is never later than Kemenag, within 1 minute, in all five cities (M3)', () => {
    const { cities } = load('../../../fixtures/kemenag-cities.json') as {
      cities: { city: string; timezone: string; coordinates: { lat: number; lng: number }; date: string; times: Record<string, string> }[];
    };
    const cases = [
      ...kemenag.days.map((d) => ({ name: `Jakarta ${d.date}`, s: base(), date: d.date, tz: TZ, published: d.times.terbit! })),
      ...cities.map((c) => ({
        name: c.city,
        s: base({ mosque: { ...sample.mosque, lat: c.coordinates.lat, lng: c.coordinates.lng, timezone: c.timezone } }),
        date: c.date,
        tz: c.timezone,
        published: c.times.terbit!,
      })),
    ];
    for (const c of cases) {
      const diff = (computeDay(c.s, c.date).adhan.terbit.getTime() - zonedTimeToInstant(c.date, c.published, c.tz).getTime()) / MIN;
      expect(diff, `${c.name} terbit never later`).toBeLessThanOrEqual(0);
      expect(diff, `${c.name} terbit within 1 minute`).toBeGreaterThanOrEqual(-1);
    }
  });

  it('matches Kemenag in four other cities within 1 minute', () => {
    const { cities } = load('../../../fixtures/kemenag-cities.json') as {
      cities: {
        city: string;
        timezone: string;
        coordinates: { lat: number; lng: number };
        date: string;
        times: Record<string, string>;
      }[];
    };
    expect(cities).toHaveLength(4);
    for (const c of cities) {
      const out = computeDay(
        base({ mosque: { ...sample.mosque, lat: c.coordinates.lat, lng: c.coordinates.lng, timezone: c.timezone } }),
        c.date,
      );
      for (const k of PRAYER_KEYS) {
        const published = zonedTimeToInstant(c.date, c.times[k]!, c.timezone);
        const diff = (out.adhan[k].getTime() - published.getTime()) / MIN;
        expect(Math.abs(diff), `${c.city} ${k}`).toBeLessThanOrEqual(1);
        if (k === 'dzuhur' || k === 'ashar' || k === 'maghrib' || k === 'isya') {
          expect(diff, `${c.city} ${k} never earlier`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('ihtiyat applied', () => {
    const withDefault = computeDay(base(), '2026-11-22').adhan.subuh;
    const without = computeDay(
      base({ prayer: { ...sample.prayer, adjustments: { subuh: 0 } } }),
      '2026-11-22',
    ).adhan.subuh;
    expect((withDefault.getTime() - without.getTime()) / MIN).toBe(2);
  });

  it('override wins', () => {
    const s = base({
      prayer: { ...sample.prayer, overrides: [{ date: '2026-11-22', times: { maghrib: '18:30' } }] },
    });
    expect(hm(computeDay(s, '2026-11-22').adhan.maghrib)).toBe('18:30');
    expect(hm(computeDay(s, '2026-11-23').adhan.maghrib)).not.toBe('18:30');
  });

  it('iqamah after and fixed', () => {
    const s = base({
      iqamah: {
        ...sample.iqamah,
        maghrib: { mode: 'after', minutes: 5 },
        isya: { mode: 'fixed', time: '20:00' },
      },
    });
    const d = computeDay(s, '2026-11-22');
    expect(d.iqamah.maghrib.getTime() - d.adhan.maghrib.getTime()).toBe(5 * MIN);
    expect(hm(d.iqamah.isya)).toBe('20:00');
  });

  it('friday jumuah replaces dzuhur iqamah', () => {
    const s = base({ jumuah: { time: '12:15' } });
    const fri = computeDay(s, '2026-11-27');
    expect(fri.isFriday).toBe(true);
    expect(hm(fri.iqamah.dzuhur)).toBe('12:15');
    const sat = computeDay(s, '2026-11-28');
    expect(sat.isFriday).toBe(false);
    expect(hm(sat.iqamah.dzuhur)).not.toBe('12:15');
  });

  it('uses mosque timezone not process timezone', () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      const other = hm(computeDay(base(), '2026-11-22').adhan.subuh);
      process.env.TZ = 'UTC';
      expect(new Date(0).getTimezoneOffset()).toBe(0); // proves process zone really is UTC
      const inUtc = hm(computeDay(base(), '2026-11-22').adhan.subuh);
      expect(inUtc).toBe(other);
      expect(inUtc).toBe('04:05');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  it('order is strictly increasing', () => {
    for (const day of kemenag.days) {
      const t = computeDay(base(), day.date).adhan;
      const seq = PRAYER_KEYS.map((k) => t[k].getTime());
      for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeGreaterThan(seq[i - 1]!);
    }
  });
});

describe('imsak (spec §7.2)', () => {
  it('is Subuh minus 10 minutes', () => {
    const day = computeDay(base(), '2027-02-15');
    expect(imsakOf(day).getTime()).toBe(day.adhan.subuh.getTime() - 10 * MIN);
    expect(hm(imsakOf(day))).toMatch(/^0[34]:\d{2}$/);
  });
});
