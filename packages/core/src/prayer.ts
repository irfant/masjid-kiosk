import { CalculationMethod, Coordinates, Madhab, PrayerTimes, Rounding } from 'adhan';
import { dtf, Lru } from './intl';
import type { Snapshot } from './snapshot';
import { PRAYER_KEYS, type PrayerKey } from './types';

export type DaySchedule = {
  date: string;
  tz: string;
  adhan: Record<PrayerKey, Date>;
  iqamah: Record<Exclude<PrayerKey, 'terbit'>, Date>;
  isFriday: boolean;
};

type Input = Pick<Snapshot, 'mosque' | 'prayer' | 'iqamah' | 'jumuah'>;

/**
 * Kemenag ihtiyat in minutes. Fajr/Asr/Isha +2 are the standard values. Dhuhr and Maghrib are
 * +3: against the published Kemenag Jakarta times (3 dates, see fixtures/kemenag-jakarta.json)
 * +2 left both consistently 1 minute early on every date, and +3 matches exactly. Being early
 * is the unsafe direction. Sunrise (Terbit) is -3, truncated: with the standard -2 it was 1 minute
 * later than published in 4 of 7 checks (Jakarta x3 + four cities); -3 is never later and within
 * 1 minute in all of them (later is the unsafe direction for Subuh's end).
 */
export const KEMENAG_DEFAULT_ADJUSTMENTS: Readonly<Record<PrayerKey, number>> = Object.freeze({
  subuh: 2, terbit: -3, dzuhur: 3, ashar: 2, maghrib: 3, isya: 2,
});
const ADHAN_ADJUSTMENT_KEY: Record<PrayerKey, 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha'> = {
  subuh: 'fajr',
  terbit: 'sunrise',
  dzuhur: 'dhuhr',
  ashar: 'asr',
  maghrib: 'maghrib',
  isya: 'isha',
};

const MIN = 60_000;

function parseYmd(localDate: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!m) throw new Error(`invalid local date: ${localDate}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function offsetMs(instant: number, tz: string): number {
  const parts = dtf('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant at which the wall clock in `tz` reads `localDate` `hhmm`. */
export function zonedTimeToInstant(localDate: string, hhmm: string, tz: string): Date {
  const [y, mo, d] = parseYmd(localDate);
  const [h, mi] = hhmm.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let guess = wall - offsetMs(wall, tz);
  guess = wall - offsetMs(guess, tz); // re-evaluate near DST transitions
  return new Date(guess);
}

/** The calendar date (YYYY-MM-DD) it is in `tz` at `instant`. */
export function localDateOf(instant: Date, tz: string): string {
  const parts = dtf('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDaysLocal(localDate: string, n: number): string {
  const [y, m, d] = parseYmd(localDate);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Imsak, shown during Ramadan: Subuh minus 10 minutes (spec §7.2). Informational, never a countdown target. */
export function imsakOf(day: DaySchedule): Date {
  return new Date(day.adhan.subuh.getTime() - 10 * MIN);
}

/** Schedules per snapshot object; a few dates each (yesterday, today, tomorrow, and one spare). */
const schedules = new WeakMap<Input, Lru<string, DaySchedule>>();
const DAYS_KEPT = 4;

/**
 * The day's prayer schedule. Memoised per snapshot object and date: snapshots are treated as
 * immutable (a new snapshot is a new object), and callers must not mutate the result.
 */
export function computeDay(s: Input, localDate: string): DaySchedule {
  let days = schedules.get(s);
  if (!days) schedules.set(s, (days = new Lru(DAYS_KEPT)));
  return days.get(localDate, () => calculateDay(s, localDate));
}

function calculateDay(s: Input, localDate: string): DaySchedule {
  const tz = s.mosque.timezone;
  const [y, m, d] = parseYmd(localDate);

  const params = CalculationMethod.Other();
  params.fajrAngle = 20;
  params.ishaAngle = 18;
  params.madhab = Madhab.Shafi;
  // Kemenag rounds seconds up, so a time is never shown earlier than published.
  params.rounding = Rounding.Up;
  const adj = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
  for (const k of PRAYER_KEYS) {
    // a stored adjustment REPLACES the Kemenag default margin
    adj[ADHAN_ADJUSTMENT_KEY[k]] = s.prayer.adjustments[k] ?? KEMENAG_DEFAULT_ADJUSTMENTS[k];
  }
  params.adjustments = { ...params.adjustments, ...adj };

  // adhan reads the runtime-local y/m/d of the Date it is given, so build it
  // from the mosque's local date components rather than from an instant.
  const pt = new PrayerTimes(new Coordinates(s.mosque.lat, s.mosque.lng), new Date(y, m - 1, d), params);
  // Sunrise is the opposite case: Kemenag truncates it (earlier is the safe side).
  const sunriseParams = Object.assign(Object.create(Object.getPrototypeOf(params)), params, {
    rounding: Rounding.None,
  });
  const exactSunrise = new PrayerTimes(
    new Coordinates(s.mosque.lat, s.mosque.lng),
    new Date(y, m - 1, d),
    sunriseParams,
  ).sunrise;
  const adhan: Record<PrayerKey, Date> = {
    subuh: pt.fajr,
    terbit: new Date(Math.floor(exactSunrise.getTime() / MIN) * MIN),
    dzuhur: pt.dhuhr,
    ashar: pt.asr,
    maghrib: pt.maghrib,
    isya: pt.isha,
  };

  for (const o of s.prayer.overrides) {
    if (o.date !== localDate) continue;
    for (const k of PRAYER_KEYS) {
      const t = o.times[k];
      if (t) adhan[k] = zonedTimeToInstant(localDate, t, tz);
    }
  }

  const isFriday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 5;

  const iqamahFor = (k: Exclude<PrayerKey, 'terbit'>): Date => {
    if (k === 'dzuhur' && isFriday) return zonedTimeToInstant(localDate, s.jumuah.time, tz);
    const rule = s.iqamah[k];
    return rule.mode === 'after'
      ? new Date(adhan[k].getTime() + rule.minutes * MIN)
      : zonedTimeToInstant(localDate, rule.time, tz);
  };

  return {
    date: localDate,
    tz,
    adhan,
    iqamah: {
      subuh: iqamahFor('subuh'),
      dzuhur: iqamahFor('dzuhur'),
      ashar: iqamahFor('ashar'),
      maghrib: iqamahFor('maghrib'),
      isya: iqamahFor('isya'),
    },
    isFriday,
  };
}
