import 'server-only';
import { checkThemeContrast, ThemeSchema } from '@masjid/core';
import type { ContentRow } from '@/lib/content/schema';
import { requirePlatformAdmin } from '@/lib/access';
import { bounded, LIST_STEP, MOSQUE_PAGE_SIZE, type Bounded } from '@/lib/paging';
import { createClient } from '@/lib/supabase/server';

// What the Admin Platform pages read, as the signed-in platform admin (RLS lets admins read every
// mosque). Every loader checks requirePlatformAdmin() itself.

function must<T>(what: string, r: { data: T; error: { code?: string } | null }): T {
  if (r.error) throw new Error(`admin: ${what} failed (${r.error.code ?? 'unknown'})`);
  return r.data;
}

export type AdminMosque = { id: string; name: string; place: string; timezone: string; version: number; screens: number };

export type MosquePage = { mosques: AdminMosque[]; page: number; pages: number; total: number };

type MosqueListRow = Omit<AdminMosque, 'version' | 'screens'> & {
  content_versions: { version: number } | { version: number }[] | null;
  screens: { id: string }[] | null;
};

/**
 * One page (1-based) of every mosque by name, MOSQUE_PAGE_SIZE at a time, with each one's
 * published version and number of screens embedded (so no separate read of all versions or all
 * screens can be cut at 1,000 rows).
 */
export async function listAllMosques(page = 1): Promise<MosquePage> {
  await requirePlatformAdmin();
  const sb = await createClient();
  const from = (Math.max(1, page) - 1) * MOSQUE_PAGE_SIZE;
  const r = await sb
    .from('mosques')
    .select('id, name, place, timezone, content_versions(version), screens(id)', { count: 'exact' })
    .order('name')
    .order('id')
    .range(from, from + MOSQUE_PAGE_SIZE - 1);
  const rows = (must('mosques', r) ?? []) as unknown as MosqueListRow[];
  const total = r.count ?? rows.length;
  return {
    mosques: rows.map(({ content_versions: cv, screens, ...m }) => ({
      ...m,
      version: (Array.isArray(cv) ? cv[0]?.version : cv?.version) ?? 0,
      screens: screens?.length ?? 0,
    })),
    page: Math.max(1, page),
    pages: Math.max(1, Math.ceil(total / MOSQUE_PAGE_SIZE)),
    total,
  };
}

/** The newest `limit` platform quotes, and whether there are more. */
export async function listPlatformQuotesAdmin(limit = LIST_STEP): Promise<Bounded<ContentRow>> {
  await requirePlatformAdmin();
  const sb = await createClient();
  const r = await sb
    .from('quotes')
    .select('id, kind, ar, text_id, text_en, ref_id, ref_en, active')
    .is('mosque_id', null)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(limit + 1);
  return bounded((must('quotes', r) ?? []) as ContentRow[], limit);
}

export type NewsItem = { id: string; text_id: string; text_en: string; publish_from: string | null; publish_until: string | null };

/** The newest `limit` news items (by when they were added), and whether there are more. */
export async function listNews(limit = LIST_STEP): Promise<Bounded<NewsItem>> {
  await requirePlatformAdmin();
  const sb = await createClient();
  const r = await sb
    .from('news')
    .select('id, text_id, text_en, publish_from, publish_until')
    .order('created_at', { ascending: false })
    .order('id')
    .limit(limit + 1);
  return bounded((must('news', r) ?? []) as NewsItem[], limit);
}

export type ThemeReport = { id: string; name: string; display: string; body: string; sky: string[]; valid: boolean; ok: boolean; failures: string[]; used: number };

/** Every theme with the same contrast check the publisher applies, and how many mosques use it. */
export async function listThemeReports(): Promise<ThemeReport[]> {
  await requirePlatformAdmin();
  const sb = await createClient();
  const themes = (must('themes', await sb.from('themes').select('id, data').order('id')) ?? []) as { id: string; data: unknown }[];
  // Counted by the database per theme (a read of every mosque's theme_id would stop at 1,000 rows).
  const counts = await Promise.all(
    themes.map(async (t) => {
      const c = await sb.from('mosques').select('id', { count: 'exact', head: true }).eq('theme_id', t.id);
      if (c.error) throw new Error(`admin: theme use failed (${c.error.code ?? 'unknown'})`);
      return [t.id, c.count ?? 0] as const;
    }),
  );
  const used = new Map<string, number>(counts);
  return themes.map((row) => {
    const p = ThemeSchema.safeParse(row.data);
    if (!p.success) return { id: row.id, name: row.id, display: '', body: '', sky: [], valid: false, ok: false, failures: [], used: used.get(row.id) ?? 0 };
    const c = checkThemeContrast(p.data);
    return {
      id: row.id,
      name: p.data.name,
      display: p.data.fonts.display,
      body: p.data.fonts.body,
      sky: Object.values(p.data.sky).map((s) => s.gradient[1]),
      valid: true,
      ok: c.ok,
      failures: c.failures,
      used: used.get(row.id) ?? 0,
    };
  });
}
