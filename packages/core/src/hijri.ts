import type { Lang } from './types';
import { dtf, Lru } from './intl';
import { addDaysLocal, localDateOf, zonedTimeToInstant } from './prayer';

type Hijri = { day: number; month: number; year: number; label: string };

/** Hijri (Umm al-Qura) date for the mosque-local calendar day, shifted by `offsetDays`. */
export function hijriDate(instant: Date, tz: string, offsetDays: -1 | 0 | 1, lang: Lang): Hijri {
  const localDate = addDaysLocal(localDateOf(instant, tz), offsetDays);
  return hijriOfLocalDate(localDate, tz, lang);
}

const ramadan = new Lru<string, boolean>(16);

export function isRamadan(localDate: string, tz: string, offsetDays: -1 | 0 | 1): boolean {
  return ramadan.get(`${localDate}|${tz}|${offsetDays}`, () =>
    hijriOfLocalDate(addDaysLocal(localDate, offsetDays), tz, 'en').month === 9,
  );
}

function hijriOfLocalDate(localDate: string, tz: string, lang: Lang): Hijri {
  // Noon avoids any date edge from timezone arithmetic.
  const noon = zonedTimeToInstant(localDate, '12:00', tz);
  const locale = `${lang}-u-ca-islamic-umalqura`;
  const numeric = parts(locale, tz, noon, { day: 'numeric', month: 'numeric', year: 'numeric' });
  const named = parts(locale, tz, noon, { month: 'long' });
  const day = Number(numeric.find((p) => p.type === 'day')!.value);
  const month = Number(numeric.find((p) => p.type === 'month')!.value);
  const year = Number(
    numeric.find((p) => (p.type as string) === 'year' || (p.type as string) === 'relatedYear')!.value,
  );
  const monthName = named.find((p) => p.type === 'month')!.value;
  return { day, month, year, label: `${day} ${monthName} ${year} H` };
}

function parts(locale: string, tz: string, d: Date, opts: Intl.DateTimeFormatOptions) {
  return dtf(locale, { timeZone: tz, ...opts }).formatToParts(d);
}
