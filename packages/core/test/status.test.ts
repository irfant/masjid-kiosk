import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { parseSnapshot } from '../src/snapshot';
import { addDaysLocal, computeDay, zonedTimeToInstant } from '../src/prayer';
import { isRamadan } from '../src/hijri';
import { formatCountdown, screenStatus } from '../src/status';

const sample = parseSnapshot(JSON.parse(readFileSync(new URL('../../../fixtures/sample-snapshot.json', import.meta.url), 'utf8')));
const TZ = sample.mosque.timezone;
const MIN = 60_000;
const at = (d: Date, minutes: number) => new Date(d.getTime() + minutes * MIN);
const local = (date: string, hhmm: string) => zonedTimeToInstant(date, hhmm, TZ);
const withQuiet = (q: Partial<typeof sample.quiet>) => ({ ...sample, quiet: { ...sample.quiet, ...q } });

describe('screenStatus', () => {
  it('before subuh targets subuh', () => {
    const st = screenStatus(sample, local('2026-11-22', '03:00'));
    expect(st.mode).toBe('next');
    expect(st.prayer).toBe('subuh');
    expect(st.target).toEqual(computeDay(sample, '2026-11-22').adhan.subuh);
  });

  it('between adhan and iqamah is iqamah', () => {
    const day = computeDay(sample, '2026-11-22');
    const st = screenStatus(sample, at(day.adhan.maghrib, 2));
    expect(st.mode).toBe('iqamah');
    expect(st.prayer).toBe('maghrib');
    expect(st.target).toEqual(day.iqamah.maghrib);
  });

  it('daily quiet for 8 minutes', () => {
    const day = computeDay(sample, '2026-11-22');
    const st = screenStatus(sample, at(day.iqamah.ashar, 3));
    expect(st.mode).toBe('quiet');
    expect(st.prayer).toBe('ashar');
    expect(st.quiet?.kind).toBe('daily');
    expect(st.quiet?.until).toEqual(at(day.iqamah.ashar, 8));
    expect(st.target).toEqual(st.quiet?.until);
  });

  it('jumuah quiet 40 minutes', () => {
    const jumuah = local('2026-11-27', sample.jumuah.time);
    const st = screenStatus(sample, at(jumuah, 30));
    expect(st.quiet?.kind).toBe('jumuah');
    expect(st.quiet?.until).toEqual(at(jumuah, 40));
    expect(st.prayer).toBe('dzuhur');
  });

  it('overlapping quiet periods pick the one ending latest', () => {
    const jumuah = local('2026-11-27', sample.jumuah.time);
    const st = screenStatus(sample, at(jumuah, 5)); // daily dzuhur (8 min) and jumuah (40 min) both active
    expect(st.quiet?.kind).toBe('jumuah');
    expect(st.quiet?.until).toEqual(at(jumuah, 40));
  });

  it('tie on end time prefers special over daily', () => {
    const ashar = computeDay(sample, '2026-11-22').iqamah.ashar;
    const start = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at(ashar, 3));
    const s = withQuiet({ special: [{ date: '2026-11-22', time: start, minutes: 5, label: { id: 'Khusus', en: 'Special' } }] });
    const st = screenStatus(s, at(ashar, 4));
    expect(st.quiet?.until).toEqual(at(ashar, 8));
    expect(st.quiet?.kind).toBe('special');
  });

  it('tarawih quiet in ramadan only', () => {
    const ram = computeDay(sample, '2027-02-15');
    const st = screenStatus(sample, at(ram.iqamah.isya, 60));
    expect(st.quiet?.kind).toBe('tarawih');
    expect(st.quiet?.until).toEqual(at(ram.iqamah.isya, 75));
    expect(st.prayer).toBe('isya');
    const non = computeDay(sample, '2026-11-22');
    expect(screenStatus(sample, at(non.iqamah.isya, 60)).mode).not.toBe('quiet');
  });

  it('tarawih on the eve of 1 Ramadan but not on the eve of Eid', () => {
    const tz = TZ;
    expect(isRamadan('2027-02-07', tz, 0)).toBe(false);
    expect(isRamadan('2027-02-08', tz, 0)).toBe(true);
    expect(isRamadan('2027-03-08', tz, 0)).toBe(true);
    expect(isRamadan('2027-03-09', tz, 0)).toBe(false);
    const eve = computeDay(sample, '2027-02-07');
    expect(screenStatus(sample, at(eve.iqamah.isya, 60)).quiet?.kind).toBe('tarawih');
    const lastNight = computeDay(sample, '2027-03-07'); // eve of the last fasting day
    expect(screenStatus(sample, at(lastNight.iqamah.isya, 60)).quiet?.kind).toBe('tarawih');
    const eidEve = computeDay(sample, '2027-03-08');
    expect(screenStatus(sample, at(eidEve.iqamah.isya, 60)).mode).not.toBe('quiet');
  });

  it('special prayer', () => {
    const s = withQuiet({ special: [{ date: '2027-03-10', time: '06:30', minutes: 45, label: { id: 'Sholat Id', en: 'Eid prayer' } }] });
    const st = screenStatus(s, local('2027-03-10', '06:50'));
    expect(st.quiet?.kind).toBe('special');
    expect(st.quiet?.label).toEqual({ id: 'Sholat Id', en: 'Eid prayer' });
    expect(st.quiet?.until).toEqual(local('2027-03-10', '07:15'));
  });

  it('after isya targets tomorrow subuh', () => {
    const st = screenStatus(sample, local('2026-11-22', '23:30'));
    expect(st.mode).toBe('next');
    expect(st.prayer).toBe('subuh');
    expect(st.target).toEqual(computeDay(sample, addDaysLocal('2026-11-22', 1)).adhan.subuh);
  });

  it('terbit is never a target', () => {
    const day = computeDay(sample, '2026-11-22');
    const st = screenStatus(sample, at(day.iqamah.subuh, 20)); // after quiet, before terbit
    expect(st.mode).toBe('next');
    expect(st.prayer).toBe('dzuhur');
  });

  it('countdown never negative after clock jump', () => {
    expect(formatCountdown(-5000)).toBe('00:00');
    const st = screenStatus(sample, local('2026-11-22', '03:00'));
    const after = screenStatus(sample, new Date(st.target.getTime() + 1));
    expect(after.mode).toBe('iqamah');
    expect(after.prayer).toBe('subuh');
    expect(after.target.getTime()).toBeGreaterThan(st.target.getTime());
  });

  it('formats', () => {
    expect(formatCountdown(3_723_000)).toBe('1:02:03');
    expect(formatCountdown(59_000)).toBe('00:59');
  });
});

describe('per-second cost (I2)', () => {
  const Real = Intl.DateTimeFormat;
  let built = 0;
  /** Counts Intl.DateTimeFormat constructions from here on. */
  const countFormatters = () => {
    built = 0;
    class Counting extends Real {
      constructor(...a: ConstructorParameters<typeof Real>) {
        super(...a);
        built++;
      }
    }
    Intl.DateTimeFormat = Counting as typeof Real;
  };
  afterEach(() => {
    Intl.DateTimeFormat = Real;
  });

  it('100 consecutive screenStatus calls on one date build no new formatters or schedules', () => {
    // A fresh object so nothing is cached from earlier tests.
    const s = withQuiet({ special: [{ date: '2026-11-22', time: '20:00', minutes: 30, label: { id: 'x', en: 'x' } }] });
    const start = local('2026-11-22', '15:00');
    screenStatus(s, start); // warm-up: the first call may build formatters and the day schedules
    const today = computeDay(s, '2026-11-22');
    countFormatters();
    for (let i = 1; i <= 100; i++) screenStatus(s, new Date(start.getTime() + i * 1000));
    expect(built).toBe(0);
    expect(computeDay(s, '2026-11-22')).toBe(today); // the cached schedule, not a recomputed one
  });

  it('memoised schedules are per snapshot object and bounded', () => {
    const a = { ...sample };
    const b = { ...sample, iqamah: { ...sample.iqamah, subuh: { mode: 'after' as const, minutes: 20 } } };
    expect(computeDay(a, '2026-11-22')).toBe(computeDay(a, '2026-11-22'));
    expect(computeDay(b, '2026-11-22').iqamah.subuh).not.toEqual(computeDay(a, '2026-11-22').iqamah.subuh);
    const first = computeDay(a, '2026-11-01');
    for (let d = 2; d <= 10; d++) computeDay(a, `2026-11-${String(d).padStart(2, '0')}`);
    expect(computeDay(a, '2026-11-01')).not.toBe(first); // evicted, recomputed
    expect(computeDay(a, '2026-11-01')).toEqual(first);
  });

  it('isRamadan is memoised', () => {
    isRamadan('2027-02-15', TZ, 0);
    countFormatters();
    for (let i = 0; i < 10; i++) expect(isRamadan('2027-02-15', TZ, 0)).toBe(true);
    expect(built).toBe(0);
  });
});
