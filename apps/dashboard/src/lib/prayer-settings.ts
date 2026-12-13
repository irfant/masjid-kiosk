import { KEMENAG_DEFAULT_ADJUSTMENTS, PRAYER_KEYS, SnapshotSchema, type PrayerKey } from '@masjid/core';
import { lt, type Issue } from './save-result';

// Prayer settings as the Jadwal form edits them. Pure (no server imports): the form validates
// with this for its live preview and the save action validates the same way, because the client
// is never trusted.

export const IQAMAH_KEYS = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const;
export type IqamahKey = (typeof IQAMAH_KEYS)[number];

/** The Kemenag margins (ihtiyat) core applies when a prayer has no stored adjustment; a stored value REPLACES them. */
export const KEMENAG_MARGINS: Readonly<Record<PrayerKey, number>> = KEMENAG_DEFAULT_ADJUSTMENTS;

export const ADJUST_LIMIT = 30;
export const MAX_IQAMAH_MINUTES = 120;
export const MAX_QUIET_MINUTES = 180;

const NAMES: Record<PrayerKey, { id: string; en: string }> = {
  subuh: { id: 'Subuh', en: 'Fajr' },
  terbit: { id: 'Terbit', en: 'Sunrise' },
  dzuhur: { id: 'Dzuhur', en: 'Dhuhr' },
  ashar: { id: 'Ashar', en: 'Asr' },
  maghrib: { id: 'Maghrib', en: 'Maghrib' },
  isya: { id: 'Isya', en: 'Isha' },
};

/** The form's values, all strings as typed ('' = not set). */
export type PrayerDraft = {
  /** '' = untouched: the Kemenag default margin applies and nothing is stored. */
  adjustments: Record<PrayerKey, string>;
  iqamah: Record<IqamahKey, { mode: 'after' | 'fixed'; minutes: string; time: string }>;
  jumuah: string;
  quiet: { daily: string; jumuah: string; tarawih: string };
  hijriOffset: string;
};

export type IqamahRule = { mode: 'after'; minutes: number } | { mode: 'fixed'; time: string };

export type PrayerValues = {
  adjustments: Partial<Record<PrayerKey, number>>;
  iqamah: Record<IqamahKey, IqamahRule>;
  jumuah: { time: string };
  quiet: { dailyMinutes: number; jumuahMinutes: number; tarawihMinutes: number };
  hijriOffset: -1 | 0 | 1;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const INT = /^[+-]?\d{1,4}$/;

/** Validates untrusted form input. Messages are bilingual; paths follow the snapshot's. */
export function validatePrayerDraft(input: unknown): { ok: true; value: PrayerValues } | { ok: false; issues: Issue[] } {
  const issues: Issue[] = [];
  const d = isObj(input) ? input : {};

  const adjustments: Partial<Record<PrayerKey, number>> = {};
  const adjIn = isObj(d.adjustments) ? d.adjustments : {};
  for (const k of PRAYER_KEYS) {
    const raw = str(adjIn[k]);
    if (raw === '') continue; // untouched: never store a value
    const n = Number(raw);
    if (!INT.test(raw) || Math.abs(n) > ADJUST_LIMIT) {
      issues.push({
        path: `prayer.adjustments.${k}`,
        message: lt(
          `Penyesuaian ${NAMES[k].id} harus bilangan bulat menit antara -${ADJUST_LIMIT} dan ${ADJUST_LIMIT}.`,
          `The ${NAMES[k].en} adjustment must be a whole number of minutes between -${ADJUST_LIMIT} and ${ADJUST_LIMIT}.`,
        ),
      });
    } else adjustments[k] = n;
  }

  const iqIn = isObj(d.iqamah) ? d.iqamah : {};
  const iqamah = {} as Record<IqamahKey, IqamahRule>;
  for (const k of IQAMAH_KEYS) {
    const r = isObj(iqIn[k]) ? (iqIn[k] as Record<string, unknown>) : {};
    if (r.mode === 'fixed') {
      const time = str(r.time);
      if (!TIME.test(time)) {
        issues.push({
          path: `iqamah.${k}`,
          message: lt(`Waktu iqamah ${NAMES[k].id} harus berformat JJ:MM, misalnya 19:30.`, `${NAMES[k].en} iqamah time must be HH:MM, e.g. 19:30.`),
        });
      } else iqamah[k] = { mode: 'fixed', time };
    } else {
      const raw = str(r.minutes);
      const n = Number(raw);
      if (!/^\d{1,3}$/.test(raw) || n > MAX_IQAMAH_MINUTES) {
        issues.push({
          path: `iqamah.${k}`,
          message: lt(
            `Jeda iqamah ${NAMES[k].id} harus bilangan bulat menit, 0 sampai ${MAX_IQAMAH_MINUTES}.`,
            `The ${NAMES[k].en} iqamah delay must be a whole number of minutes, 0 to ${MAX_IQAMAH_MINUTES}.`,
          ),
        });
      } else iqamah[k] = { mode: 'after', minutes: n };
    }
  }

  const jumuah = str(d.jumuah);
  if (!TIME.test(jumuah)) {
    issues.push({ path: 'jumuah', message: lt('Waktu Jumat harus berformat JJ:MM, misalnya 12:00.', 'Friday prayer time must be HH:MM, e.g. 12:00.') });
  }

  const qIn = isObj(d.quiet) ? d.quiet : {};
  const quietField = (raw: string, path: string, labelId: string, labelEn: string): number => {
    const n = Number(raw);
    if (!/^\d{1,3}$/.test(raw) || n > MAX_QUIET_MINUTES) {
      issues.push({
        path,
        message: lt(
          `Lama waktu hening ${labelId} harus bilangan bulat menit, 0 sampai ${MAX_QUIET_MINUTES}.`,
          `The quiet time for ${labelEn} must be a whole number of minutes, 0 to ${MAX_QUIET_MINUTES}.`,
        ),
      });
      return 0;
    }
    return n;
  };
  const dailyMinutes = quietField(str(qIn.daily), 'quiet.dailyMinutes', 'sholat harian', 'daily prayers');
  const jumuahMinutes = quietField(str(qIn.jumuah), 'quiet.jumuahMinutes', 'sholat Jumat', 'Friday prayer');
  const tarawihMinutes = quietField(str(qIn.tarawih), 'quiet.tarawihMinutes', 'tarawih', 'tarawih');

  const hijriRaw = str(d.hijriOffset);
  if (hijriRaw !== '-1' && hijriRaw !== '0' && hijriRaw !== '1' && hijriRaw !== '+1') {
    issues.push({ path: 'prayer.hijriOffset', message: lt('Koreksi tanggal Hijriah hanya boleh -1, 0, atau 1.', 'The Hijri date correction can only be -1, 0 or 1.') });
  }

  if (issues.length > 0) return { ok: false, issues };
  const hijriOffset = (hijriRaw === '+1' ? 1 : Number(hijriRaw)) as -1 | 0 | 1;
  return { ok: true, value: { adjustments, iqamah, jumuah: { time: jumuah }, quiet: { dailyMinutes, jumuahMinutes, tarawihMinutes }, hijriOffset } };
}

export type StoredSettings = { prayer: unknown; iqamah: unknown; jumuah: unknown; quiet: unknown };

/**
 * The settings rows to write: the stored `prayer` and `quiet` objects keep what the form does
 * not edit (manual per-date overrides, special quiet times, the method), the form's values
 * replace the rest. The result is checked against core's schema pieces before it is returned.
 */
export function mergeSettings(
  stored: Pick<StoredSettings, 'prayer' | 'quiet'>,
  v: PrayerValues,
): { ok: true; row: { prayer: unknown; iqamah: unknown; jumuah: unknown; quiet: unknown } } | { ok: false; issues: Issue[] } {
  const basePrayer = isObj(stored.prayer) ? stored.prayer : {};
  const baseQuiet = isObj(stored.quiet) ? stored.quiet : {};
  const row = {
    prayer: { ...basePrayer, method: 'kemenag', adjustments: v.adjustments, hijriOffset: v.hijriOffset },
    iqamah: v.iqamah,
    jumuah: v.jumuah,
    quiet: { ...baseQuiet, ...v.quiet },
  };
  const shape = SnapshotSchema.shape;
  const checks = [
    ['prayer', shape.prayer.safeParse(row.prayer)],
    ['iqamah', shape.iqamah.safeParse(row.iqamah)],
    ['jumuah', shape.jumuah.safeParse(row.jumuah)],
    ['quiet', shape.quiet.safeParse(row.quiet)],
  ] as const;
  const bad = checks.filter(([, r]) => !r.success).map(([path]) => path);
  if (bad.length > 0) {
    return {
      ok: false,
      issues: bad.map((path) => ({
        path,
        message: lt('Pengaturan jadwal tidak valid dan tidak disimpan. Periksa kembali isiannya.', 'The prayer settings are not valid and were not saved. Please check the fields.'),
      })),
    };
  }
  return { ok: true, row };
}

const num = (v: unknown, fallback: string): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : fallback);

/** The form's starting values from the stored rows (anything unreadable falls back to a default). */
export function draftFromStored(s: StoredSettings): PrayerDraft {
  const prayer = isObj(s.prayer) ? s.prayer : {};
  const adj = isObj(prayer.adjustments) ? prayer.adjustments : {};
  const iq = isObj(s.iqamah) ? s.iqamah : {};
  const q = isObj(s.quiet) ? s.quiet : {};
  const jumuah = isObj(s.jumuah) && typeof s.jumuah.time === 'string' ? s.jumuah.time : '12:00';
  const adjustments = Object.fromEntries(PRAYER_KEYS.map((k) => [k, typeof adj[k] === 'number' ? String(adj[k]) : ''])) as Record<PrayerKey, string>;
  const iqamah = Object.fromEntries(
    IQAMAH_KEYS.map((k) => {
      const r = isObj(iq[k]) ? (iq[k] as Record<string, unknown>) : {};
      return r.mode === 'fixed' && typeof r.time === 'string'
        ? [k, { mode: 'fixed', minutes: '10', time: r.time }]
        : [k, { mode: 'after', minutes: num(r.minutes, k === 'maghrib' ? '5' : '10'), time: '' }];
    }),
  ) as PrayerDraft['iqamah'];
  const h = prayer.hijriOffset;
  return {
    adjustments,
    iqamah,
    jumuah,
    quiet: { daily: num(q.dailyMinutes, '8'), jumuah: num(q.jumuahMinutes, '40'), tarawih: num(q.tarawihMinutes, '75') },
    hijriOffset: h === -1 || h === 1 ? String(h) : '0',
  };
}
