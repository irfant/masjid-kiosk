import 'server-only';
import { bounded, LIST_MAX, LIST_STEP, type Bounded } from '@/lib/paging';
import { createClient } from '@/lib/supabase/server';
import type { ContentRow, ContentTable } from './schema';
import { CONTENT_COLUMNS } from './sections';

// What the content pages read, as the signed-in user (RLS), scoped to the mosque.

function must<T>(what: string, r: { data: T; error: { code?: string } | null }): T {
  if (r.error) throw new Error(`content: ${what} failed (${r.error.code ?? 'unknown'})`);
  return r.data;
}

/**
 * The mosque's newest `limit` rows of `table` (sermons and events by date, announcements and
 * quotes by when they were added; the weekly classes by day), and whether there are more.
 * `orderContent` then puts them in page order. Bounded: the database answers at most 1,000 rows.
 */
export async function listContent(table: ContentTable, mosqueId: string, limit = LIST_STEP): Promise<Bounded<ContentRow>> {
  const sb = await createClient();
  const base = sb.from(table).select(CONTENT_COLUMNS[table]).eq('mosque_id', mosqueId);
  const r = await (table === 'sermons'
    ? base.order('date', { ascending: false })
    : table === 'events'
      ? base.order('starts_at', { ascending: false })
      : table === 'announcements' || table === 'quotes'
        ? base.order('created_at', { ascending: false })
        : base.order('day', { ascending: true }).order('slot_id', { ascending: true })
  )
    .order('id')
    .limit(limit + 1);
  return bounded((must(table, r) ?? []) as unknown as ContentRow[], limit);
}

/** The platform's quotes (read-only for mosques) and the ids this mosque has hidden. */
export async function listPlatformQuotes(mosqueId: string): Promise<{ quotes: ContentRow[]; hiddenIds: string[] }> {
  const sb = await createClient();
  const [q, h] = await Promise.all([
    // Newest LIST_MAX platform quotes; the hidden ids are only those of the listed quotes' kind.
    sb.from('quotes').select(CONTENT_COLUMNS.quotes).is('mosque_id', null).order('created_at', { ascending: false }).order('id').limit(LIST_MAX),
    sb.from('hidden_platform_items').select('item_id').eq('mosque_id', mosqueId).eq('item_type', 'quote').limit(1000),
  ]);
  return {
    quotes: (must('platform quotes', q) ?? []) as unknown as ContentRow[],
    hiddenIds: ((must('hidden items', h) ?? []) as { item_id: string }[]).map((r) => r.item_id),
  };
}

export type ScreenOption = { key: string; name_id: string; name_en: string };

export async function listScreens(mosqueId: string): Promise<ScreenOption[]> {
  const sb = await createClient();
  const r = await sb.from('screens').select('key, name_id, name_en').eq('mosque_id', mosqueId).order('created_at', { ascending: true });
  return (must('screens', r) ?? []) as ScreenOption[];
}

/** The screen the TV preview shows: `main` when the mosque has it, otherwise its first screen. */
export const previewScreenKey = (screens: readonly ScreenOption[]) => (screens.find((s) => s.key === 'main') ?? screens[0])?.key ?? 'main';
