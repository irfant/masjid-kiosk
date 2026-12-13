import { zonedTimeToInstant } from '@masjid/core';
import { getT, type Lang } from '@/i18n';
import { formatDate, formatDateTime } from '@/lib/format';
import type { ContentRow, ContentTable } from './schema';

// How a stored row reads in a list: a title, supporting lines and (quotes) the Arabic.

export type RowView = { title: string; lines: string[]; arabic?: string; badge?: string };
export type ScreenNames = Record<string, { id: string; en: string }>;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** The row's text in the UI language, falling back to Indonesian (as the TV does). */
const pick = (lang: Lang, idText: unknown, enText: unknown) => (lang === 'en' && str(enText).trim() ? str(enText) : str(idText));

export function describeRow(table: ContentTable, row: ContentRow, o: { lang: Lang; tz: string; screens?: ScreenNames }): RowView {
  const { lang, tz } = o;
  const t = getT(lang);
  const lines: string[] = [];
  const title = table === 'announcements' || table === 'quotes' ? pick(lang, row.text_id, row.text_en) : pick(lang, row.title_id, row.title_en);

  switch (table) {
    case 'sermons': {
      lines.push(formatDate(zonedTimeToInstant(str(row.date), '12:00', tz), tz, lang));
      if (str(row.khatib)) lines.push(t('content.list.khatib', { name: str(row.khatib) }));
      if (str(row.imam)) lines.push(t('content.list.imam', { name: str(row.imam) }));
      break;
    }
    case 'classes': {
      const day = t(`day.${Number(row.day) as 0 | 1 | 2 | 3 | 4 | 5 | 6}`);
      lines.push(t('content.list.weekly', { day, slot: pick(lang, row.slot_id, row.slot_en) }));
      if (str(row.teacher)) lines.push(t('content.list.teacher', { name: str(row.teacher) }));
      break;
    }
    case 'events': {
      lines.push(formatDateTime(new Date(str(row.starts_at)), tz, lang));
      const place = pick(lang, row.place_id, row.place_en);
      if (place) lines.push(t('content.list.place', { name: place }));
      break;
    }
    case 'announcements': {
      const keys = Array.isArray(row.screen_keys) ? (row.screen_keys as string[]) : null;
      lines.push(
        t('content.list.screens', {
          names: keys ? keys.map((k) => (o.screens?.[k] ? pick(lang, o.screens[k]!.id, o.screens[k]!.en) : k)).join(', ') : t('content.list.allScreens'),
        }),
      );
      const from = row.starts_at ? t('content.list.from', { when: formatDateTime(new Date(str(row.starts_at)), tz, lang) }) : '';
      const until = row.ends_at ? t('content.list.until', { when: formatDateTime(new Date(str(row.ends_at)), tz, lang) }) : '';
      if (from || until) lines.push([from, until].filter(Boolean).join(' '));
      break;
    }
    case 'quotes': {
      const ref = pick(lang, row.ref_id, row.ref_en);
      lines.push(`${t(row.kind === 'hadith' ? 'content.kind.hadith' : 'content.kind.verse')}, ${ref}`);
      return { title, lines, ...(str(row.ar) ? { arabic: str(row.ar) } : {}) };
    }
  }
  return { title, lines };
}
