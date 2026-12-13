import { getT, type Lang } from '@/i18n';

// Dates and times in the mosque's own time zone. Times are HH:MM (24 h), as on the TV.

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(o)}`;
  let f = cache.get(key);
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(locale, o)));
  return f;
}

export function formatTime(d: Date | number, tz: string): string {
  return fmt('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

/** "Senin, 23 November 2026" / "Monday, 23 November 2026". Indonesian says Ahad for Sunday. */
export function formatDate(d: Date | number, tz: string, lang: Lang): string {
  const parts = fmt('en-US', { timeZone: tz, weekday: 'short', day: 'numeric', year: 'numeric' }).formatToParts(d);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')!.value);
  const day = parts.find((p) => p.type === 'day')!.value;
  const year = parts.find((p) => p.type === 'year')!.value;
  const month = fmt(lang === 'id' ? 'id-ID' : 'en-GB', { timeZone: tz, month: 'long' }).format(d);
  const t = getT(lang);
  return `${t(`day.${weekday as 0 | 1 | 2 | 3 | 4 | 5 | 6}`)}, ${day} ${month} ${year}`;
}

/** Indonesian zone names; other zones by their IANA name. */
export function tzLabel(tz: string): string {
  if (tz === 'Asia/Jakarta' || tz === 'Asia/Pontianak') return 'WIB';
  if (tz === 'Asia/Makassar') return 'WITA';
  if (tz === 'Asia/Jayapura') return 'WIT';
  return tz;
}

/** "Senin, 23 November 2026 pukul 07:12 WIB". */
export function formatDateTime(d: Date | number, tz: string, lang: Lang): string {
  return getT(lang)('date.at', { date: formatDate(d, tz, lang), time: `${formatTime(d, tz)} ${tzLabel(tz)}` });
}
