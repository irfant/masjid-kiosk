import { computeDay } from '@masjid/core';
import { formatTime } from './format';
import { todayAndTomorrow } from './prayer-times';
import type { PrayerKey } from '@masjid/core';

type ComputeInput = Parameters<typeof computeDay>[0];

export type PreviewRow = { key: PrayerKey; adhan: string; iqamah: string | null };
export type PreviewDay = { date: string; isFriday: boolean; rows: PreviewRow[] };

/**
 * Today's and tomorrow's times as HH:MM in the mosque's zone, computed with core: the same
 * calculation the server (overview, snapshot) and the TV use, so the preview always matches.
 */
export function buildPreview(input: ComputeInput, now: Date): { today: PreviewDay; tomorrow: PreviewDay } {
  const tz = input.mosque.timezone;
  const days = todayAndTomorrow(input, now);
  const fmt = (d: (typeof days)['today']): PreviewDay => ({
    date: d.date,
    isFriday: d.isFriday,
    rows: d.rows.map((r) => ({ key: r.key, adhan: formatTime(r.adhan, tz), iqamah: r.iqamah === null ? null : formatTime(r.iqamah, tz) })),
  });
  return { today: fmt(days.today), tomorrow: fmt(days.tomorrow) };
}
