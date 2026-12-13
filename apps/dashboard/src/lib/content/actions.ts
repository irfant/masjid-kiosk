'use server';

import { revalidatePath } from 'next/cache';
import { requireMember } from '@/lib/access';
import { publishAfterSave } from '@/lib/publish';
import { lt, type Issue, type SaveResult } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';
import { isContentTable, parseDraft, type ContentCtx, type ContentTable } from './schema';
import { CONTENT_SLUG } from './sections';

// Server actions of the content pages (khutbah, kajian, agenda, pengumuman, kutipan). Generic over
// the table: validate the untrusted input with the table's schema, write through the caller's own
// RLS client scoped to the mosque (zero rows written = not saved), and only then publish to the
// screens. Any member (owners, editors, platform admins) may write content.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const refuse = (issues: Issue[]): SaveResult => ({ ok: false, saved: false, issues });
const NOT_SAVED = refuse([{ path: '', message: lt('Perubahan belum tersimpan. Coba lagi sebentar lagi.', 'The changes were not saved. Please try again shortly.') }]);
const GONE = refuse([{ path: '', message: lt('Item ini sudah tidak ada. Muat ulang halaman untuk melihat daftar terbaru.', 'This item no longer exists. Reload the page to see the latest list.') }]);

async function publish(mosqueId: string, userId: string, table: ContentTable | null): Promise<SaveResult> {
  revalidatePath(`/m/${mosqueId}`);
  if (table) revalidatePath(`/m/${mosqueId}/${CONTENT_SLUG[table]}`);
  const r = await publishAfterSave(mosqueId, userId);
  return r.ok ? r : { ok: false, saved: true, issues: r.issues };
}

/** The mosque's time zone and screen keys, read as the user (RLS). Null when it cannot be read. */
async function loadCtx(sb: Awaited<ReturnType<typeof createClient>>, mosqueId: string): Promise<ContentCtx | null> {
  const [m, s] = await Promise.all([
    sb.from('mosques').select('timezone').eq('id', mosqueId).maybeSingle(),
    sb.from('screens').select('key').eq('mosque_id', mosqueId),
  ]);
  const tz = (m.data as { timezone?: unknown } | null)?.timezone;
  if (m.error || s.error || typeof tz !== 'string') return null;
  return { tz, screenKeys: ((s.data ?? []) as { key: string }[]).map((r) => r.key) };
}

/**
 * Adds a new item (no `id`) or changes an existing one (`id`) of `table` in this mosque, then
 * publishes. `input` is `{ id?, draft }`; the draft is the form's values, validated here again.
 */
export async function saveContent(table: ContentTable, mosqueId: string, input: unknown): Promise<SaveResult> {
  if (!isContentTable(table) || typeof mosqueId !== 'string' || !UUID.test(mosqueId) || !isObj(input)) return NOT_SAVED;
  const id = input.id;
  if (id !== undefined && (typeof id !== 'string' || !UUID.test(id))) return NOT_SAVED;
  const { user } = await requireMember(mosqueId);

  const sb = await createClient();
  const ctx = await loadCtx(sb, mosqueId);
  if (!ctx) return NOT_SAVED;
  const v = parseDraft(table, input.draft, ctx);
  if (!v.ok) return refuse(v.issues);

  const w =
    id === undefined
      ? await sb.from(table).insert({ ...v.row, mosque_id: mosqueId }).select('id')
      : await sb.from(table).update(v.row).eq('id', id).eq('mosque_id', mosqueId).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) {
    if (id === undefined) return NOT_SAVED;
    // zero rows updated: the row is gone (or foreign), or the write was denied. Tell them apart.
    const exists = await sb.from(table).select('id').eq('id', id).eq('mosque_id', mosqueId).maybeSingle();
    return exists.error || exists.data ? NOT_SAVED : GONE;
  }
  return publish(mosqueId, user.id, table);
}

/** Deletes one item of this mosque, then publishes (it disappears from the screens). */
export async function deleteContent(table: ContentTable, mosqueId: string, id: string): Promise<SaveResult> {
  if (!isContentTable(table) || typeof mosqueId !== 'string' || !UUID.test(mosqueId) || typeof id !== 'string' || !UUID.test(id)) return NOT_SAVED;
  const { user } = await requireMember(mosqueId);

  const sb = await createClient();
  const w = await sb.from(table).delete().eq('id', id).eq('mosque_id', mosqueId).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  return publish(mosqueId, user.id, table);
}

/** Hides a platform quote at this mosque only (or shows it again). Platform rows themselves never change. */
export async function setPlatformQuoteHidden(mosqueId: string, quoteId: string, hidden: boolean): Promise<SaveResult> {
  if (typeof mosqueId !== 'string' || !UUID.test(mosqueId) || typeof quoteId !== 'string' || !UUID.test(quoteId) || typeof hidden !== 'boolean') return NOT_SAVED;
  const { user } = await requireMember(mosqueId);

  const sb = await createClient();
  const q = await sb.from('quotes').select('id').eq('id', quoteId).is('mosque_id', null).maybeSingle();
  if (q.error || !q.data) return GONE;

  const w = hidden
    ? await sb
        .from('hidden_platform_items')
        .upsert({ mosque_id: mosqueId, item_type: 'quote', item_id: quoteId }, { onConflict: 'mosque_id,item_type,item_id', ignoreDuplicates: true })
    : await sb.from('hidden_platform_items').delete().eq('mosque_id', mosqueId).eq('item_type', 'quote').eq('item_id', quoteId);
  if (w.error) return NOT_SAVED;
  return publish(mosqueId, user.id, 'quotes');
}
