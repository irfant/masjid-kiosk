import { localDateOf } from '@masjid/core';
import type { MessageKey } from '@/i18n';
import type { ContentRow, ContentTable } from './schema';

// Whether an item reaches the screens, by the same rules as `buildSnapshot` in @masjid/cloud:
//  - sermon: the next one on or after today (mosque time). The snapshot may also carry the latest
//    of the last 6 days, but the TV hides any sermon before today (apps/screen/src/tiles.ts),
//    so a past sermon is never marked as shown here.
//  - events: from one day ago, the first 8
//  - announcements: until their end (the TV hides them before their start by itself)
//  - classes and quotes: while active (platform quotes: and not hidden for this mosque)
// An announcement that has not started is "scheduled" (reason announceNotYet), not hidden.
// The lists use it to mark what will not appear, with the reason.

export type Visibility =
  | { shown: true }
  | { shown: false; reason: MessageKey; /** An ISO instant the reason mentions (a scheduled announcement's start). */ when?: string };

export type VisibilityCtx = { now: Date; tz: string };

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_EVENTS_ON_SCREEN = 8;

const SHOWN: Visibility = { shown: true };
const no = (reason: MessageKey, when?: string): Visibility => ({ shown: false, reason, ...(when ? { when } : {}) });
const ms = (v: unknown) => (typeof v === 'string' ? new Date(v).getTime() : NaN);

/** id → visibility, for the rows of one table. Rows need an `id`. */
export function visibilityMap(table: ContentTable, rows: readonly ContentRow[], ctx: VisibilityCtx): Map<string, Visibility> {
  const out = new Map<string, Visibility>();
  const nowMs = ctx.now.getTime();
  const id = (r: ContentRow) => String(r.id);

  switch (table) {
    case 'sermons': {
      const today = localDateOf(ctx.now, ctx.tz);
      const pickedDate = rows.map((r) => String(r.date)).sort().find((d) => d >= today);
      let pickedId: string | undefined;
      for (const r of rows) if (String(r.date) === pickedDate && pickedId === undefined) pickedId = id(r);
      for (const r of rows) {
        const d = String(r.date);
        out.set(id(r), id(r) === pickedId ? SHOWN : d < today ? no('vis.sermonPast') : no('vis.sermonLater'));
      }
      break;
    }
    case 'classes':
      for (const r of rows) out.set(id(r), r.active === false ? no('vis.inactive') : SHOWN);
      break;
    case 'events': {
      const upcoming = rows.filter((r) => ms(r.starts_at) >= nowMs - DAY_MS).sort((a, b) => ms(a.starts_at) - ms(b.starts_at));
      const onScreen = new Set(upcoming.slice(0, MAX_EVENTS_ON_SCREEN).map(id));
      for (const r of rows) {
        out.set(id(r), onScreen.has(id(r)) ? SHOWN : ms(r.starts_at) < nowMs - DAY_MS ? no('vis.eventPast') : no('vis.eventLater'));
      }
      break;
    }
    case 'announcements':
      for (const r of rows) {
        out.set(id(r), ms(r.ends_at) <= nowMs ? no('vis.announceEnded') : ms(r.starts_at) > nowMs ? no('vis.announceNotYet', String(r.starts_at)) : SHOWN);
      }
      break;
    case 'quotes':
      for (const r of rows) out.set(id(r), r.active === false ? no('vis.inactive') : SHOWN);
      break;
  }
  return out;
}

/** One row's visibility, judged among `others` (the other rows of the table, for sermons and events). */
export function visibility(table: ContentTable, row: ContentRow, ctx: VisibilityCtx, others: readonly ContentRow[] = []): Visibility {
  const all = others.some((o) => o.id === row.id) ? others : [...others, row];
  return visibilityMap(table, all, ctx).get(String(row.id)) ?? SHOWN;
}
