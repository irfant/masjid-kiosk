import type { PrayerKey } from '@masjid/core';

// Client-safe (no prayer calculation here): picks the next prayer from precomputed times.

export type PrayerRow = { key: PrayerKey; adhan: number; iqamah: number | null };
export type DayTimes = { date: string; isFriday: boolean; rows: PrayerRow[] };
export type NextPrayer = { key: PrayerKey; adhan: number; tomorrow: boolean; friday: boolean };

/** The first obligatory prayer (not Terbit) whose adhan is after `now`, else tomorrow's Subuh. */
export function findNext(today: DayTimes, tomorrow: DayTimes, now: number): NextPrayer | null {
  const hit = today.rows.find((r) => r.key !== 'terbit' && r.adhan > now);
  if (hit) return { key: hit.key, adhan: hit.adhan, tomorrow: false, friday: today.isFriday };
  const subuh = tomorrow.rows.find((r) => r.key === 'subuh');
  return subuh ? { key: 'subuh', adhan: subuh.adhan, tomorrow: true, friday: tomorrow.isFriday } : null;
}
