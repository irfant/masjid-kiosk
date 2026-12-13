import { addDaysLocal, computeDay, localDateOf, PRAYER_KEYS, SnapshotSchema } from '@masjid/core';
import type { DayTimes } from './next-prayer';

type ComputeInput = Parameters<typeof computeDay>[0];

export type MosqueForPrayer = { id: string; name: string; place: string; lat: number; lng: number; timezone: string };
export type SettingsForPrayer = { prayer: unknown; iqamah: unknown; jumuah: unknown };

/** computeDay's input from a mosque row and its settings, or null when the stored settings are invalid. */
export function prayerInput(m: MosqueForPrayer, s: SettingsForPrayer | null): ComputeInput | null {
  if (!s) return null;
  const shape = SnapshotSchema.shape;
  const mosque = shape.mosque.safeParse({ id: m.id, name: m.name, place: m.place, lat: m.lat, lng: m.lng, timezone: m.timezone });
  const prayer = shape.prayer.safeParse(s.prayer);
  const iqamah = shape.iqamah.safeParse(s.iqamah);
  const jumuah = shape.jumuah.safeParse(s.jumuah);
  if (!mosque.success || !prayer.success || !iqamah.success || !jumuah.success) return null;
  return { mosque: mosque.data, prayer: prayer.data, iqamah: iqamah.data, jumuah: jumuah.data };
}

function dayTimes(input: ComputeInput, localDate: string): DayTimes {
  const d = computeDay(input, localDate);
  return {
    date: d.date,
    isFriday: d.isFriday,
    rows: PRAYER_KEYS.map((key) => ({
      key,
      adhan: d.adhan[key].getTime(),
      iqamah: key === 'terbit' ? null : d.iqamah[key].getTime(),
    })),
  };
}

/** Today's and tomorrow's times in the mosque's calendar. */
export function todayAndTomorrow(input: ComputeInput, now: Date): { today: DayTimes; tomorrow: DayTimes } {
  const today = localDateOf(now, input.mosque.timezone);
  return { today: dayTimes(input, today), tomorrow: dayTimes(input, addDaysLocal(today, 1)) };
}
