import 'server-only';
import { publishMosque } from '@masjid/cloud';
import { getCloudDeps } from '@/lib/cloud';
import { lt, type Issue } from '@/lib/save-result';
import { serviceClient } from '@/lib/supabase/service';

export type RepublishResult =
  | { mosqueId: string; name: string; ok: true; version: number }
  | { mosqueId: string; name: string; ok: false; issues: Issue[] };

const UNREACHABLE: Issue = {
  path: 'publish',
  message: lt(
    'Layar masjid ini belum bisa dihubungi. Layar tetap menampilkan versi sebelumnya.',
    "This mosque's screens could not be reached. They keep showing the previous version.",
  ),
};

/** Mosques listed per request: below PostgREST's max_rows (1000), which would cut a longer list silently. */
export const MOSQUE_PAGE = 500;

/** Every mosque (id, name) by name, read page by page so none is ever cut off. */
async function allMosques(): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  for (let from = 0; ; from += MOSQUE_PAGE) {
    const r = await serviceClient().from('mosques').select('id, name').order('name').order('id').range(from, from + MOSQUE_PAGE - 1);
    if (r.error) throw new Error(`republishAll: listing mosques failed (${r.error.code ?? 'unknown'})`);
    const page = (r.data ?? []) as { id: string; name: string }[];
    out.push(...page);
    if (page.length < MOSQUE_PAGE) return out;
  }
}

/**
 * Publishes every mosque, one after the other (never in parallel, to spare the database and
 * storage), as `actor` (null for the nightly job). A failure is reported for that mosque only and
 * the others still publish. Uses the service role: callers must have checked the caller's rights
 * (the cron secret, or a platform admin).
 */
export async function republishAll(actor: string | null): Promise<RepublishResult[]> {
  const mosques = await allMosques();
  const deps = getCloudDeps();
  const out: RepublishResult[] = [];
  for (const m of mosques) {
    try {
      const p = await publishMosque(deps, m.id, actor);
      out.push(p.ok ? { mosqueId: m.id, name: m.name, ok: true, version: p.version } : { mosqueId: m.id, name: m.name, ok: false, issues: p.issues });
    } catch (e) {
      console.error(`republish of mosque ${m.id} failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      out.push({ mosqueId: m.id, name: m.name, ok: false, issues: [UNREACHABLE] });
    }
  }
  return out;
}
