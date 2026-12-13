import { localDateOf } from '@masjid/core';
import type { ContentRow, ContentTable } from './schema';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The order a page lists a table in, most relevant first. Sermons: today and later (nearest
 * first), then past ones (newest first). Events: from one day ago (soonest first), then older
 * (latest first). Classes: Monday first, Sunday last. Announcements and quotes: newest first.
 */
export function orderContent(table: ContentTable, rows: readonly ContentRow[], o: { now: Date; tz: string }): ContentRow[] {
  switch (table) {
    case 'sermons': {
      const today = localDateOf(o.now, o.tz);
      const d = (r: ContentRow) => String(r.date);
      return [
        ...rows.filter((r) => d(r) >= today).sort((a, b) => d(a).localeCompare(d(b))),
        ...rows.filter((r) => d(r) < today).sort((a, b) => d(b).localeCompare(d(a))),
      ];
    }
    case 'events': {
      const t = (r: ContentRow) => new Date(String(r.starts_at)).getTime();
      const floor = o.now.getTime() - DAY_MS;
      return [...rows.filter((r) => t(r) >= floor).sort((a, b) => t(a) - t(b)), ...rows.filter((r) => t(r) < floor).sort((a, b) => t(b) - t(a))];
    }
    case 'classes':
      return [...rows].sort((a, b) => ((Number(a.day) + 6) % 7) - ((Number(b.day) + 6) % 7));
    default:
      return [...rows];
  }
}
