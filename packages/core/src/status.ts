import { isRamadan } from './hijri';
import { addDaysLocal, computeDay, localDateOf, zonedTimeToInstant, type DaySchedule } from './prayer';
import type { Snapshot } from './snapshot';
import type { LocalText, PrayerKey } from './types';

type ObligatoryPrayer = Exclude<PrayerKey, 'terbit'>;
type QuietKind = 'daily' | 'jumuah' | 'tarawih' | 'special';
type Quiet = { until: Date; kind: QuietKind; label?: LocalText };

export type ScreenStatus = {
  mode: 'next' | 'iqamah' | 'quiet';
  /**
   * The prayer this status is about. For `quiet.kind === 'special'` it is only the
   * most recent adhan; consumers must title the screen from `quiet.kind`/`quiet.label`.
   */
  prayer: ObligatoryPrayer;
  target: Date;
  quiet?: Quiet;
};

const MIN = 60_000;
const PRAYERS: ObligatoryPrayer[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];
/** Tie-break when quiet periods end at the same instant: higher wins. */
const PRIORITY: Record<QuietKind, number> = { daily: 0, jumuah: 1, tarawih: 2, special: 3 };

/** The quiet period covering `now` that belongs to `day`'s schedule, or null. */
export function quietPeriodAt(s: Snapshot, day: DaySchedule, now: Date): Quiet | null {
  const q = s.quiet;
  const windows: (Quiet & { start: Date })[] = [];
  const add = (kind: QuietKind, start: Date, minutes: number, label?: LocalText) => {
    if (minutes > 0) windows.push({ kind, start, until: new Date(start.getTime() + minutes * MIN), label });
  };

  for (const p of PRAYERS) add('daily', day.iqamah[p], q.dailyMinutes);
  if (day.isFriday) add('jumuah', zonedTimeToInstant(day.date, s.jumuah.time, day.tz), q.jumuahMinutes);
  // Tarawih is prayed on the evening before each fasting day.
  if (isRamadan(addDaysLocal(day.date, 1), day.tz, s.prayer.hijriOffset)) {
    add('tarawih', day.iqamah.isya, q.tarawihMinutes);
  }
  for (const sp of q.special) {
    if (sp.date === day.date) add('special', zonedTimeToInstant(day.date, sp.time, day.tz), sp.minutes, sp.label);
  }

  let best: Quiet | null = null;
  for (const w of windows) {
    if (w.start > now || now >= w.until) continue;
    const better =
      !best ||
      w.until > best.until ||
      (w.until.getTime() === best.until.getTime() && PRIORITY[w.kind] > PRIORITY[best.kind]);
    if (better) best = { kind: w.kind, until: w.until, ...(w.label ? { label: w.label } : {}) };
  }
  return best;
}

export function screenStatus(s: Snapshot, now: Date): ScreenStatus {
  const tz = s.mosque.timezone;
  const today = localDateOf(now, tz);
  const days = [-1, 0, 1].map((n) => computeDay(s, addDaysLocal(today, n)));
  const [yesterday, todaySched] = days as [DaySchedule, DaySchedule, DaySchedule];

  // Quiet takes priority. Yesterday is checked too for windows that straddle midnight.
  let quiet: Quiet | null = null;
  for (const day of [yesterday, todaySched]) {
    const q = quietPeriodAt(s, day, now);
    if (q && (!quiet || q.until > quiet.until)) quiet = q;
  }
  if (quiet) {
    // The prayer being held: the latest obligatory adhan that has already passed.
    let prayer: ObligatoryPrayer = 'subuh';
    let latest = -Infinity;
    for (const day of days) {
      for (const p of PRAYERS) {
        const t = day.adhan[p].getTime();
        if (t <= now.getTime() && t > latest) {
          latest = t;
          prayer = p;
        }
      }
    }
    return { mode: 'quiet', prayer, target: quiet.until, quiet };
  }

  // First prayer whose iqamah is still ahead: before its adhan we count to the
  // adhan, after it to the iqamah.
  const upcoming: { prayer: ObligatoryPrayer; adhan: Date; iqamah: Date }[] = [];
  for (const day of days) {
    for (const p of PRAYERS) upcoming.push({ prayer: p, adhan: day.adhan[p], iqamah: day.iqamah[p] });
  }
  upcoming.sort((a, b) => a.adhan.getTime() - b.adhan.getTime());
  const cur = upcoming.find((u) => u.iqamah > now)!;
  return cur.adhan > now
    ? { mode: 'next', prayer: cur.prayer, target: cur.adhan }
    : { mode: 'iqamah', prayer: cur.prayer, target: cur.iqamah };
}

/** `H:MM:SS` from one hour up, otherwise `MM:SS`; never negative. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
