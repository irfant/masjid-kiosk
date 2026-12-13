'use server';

import { revalidatePath } from 'next/cache';
import { lm } from '@/i18n/local';
import { requireMember } from '@/lib/access';
import { publishAfterSave } from '@/lib/publish';
import type { SaveResult } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';
import { removeObjectIfUnused } from './objects';

// Changes to the media list. Each writes through the caller's own RLS client scoped to the
// mosque (zero rows written = not saved), then publishes. Any member may do them.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const refuse = (message: ReturnType<typeof lm>): SaveResult => ({ ok: false, saved: false, issues: [{ path: '', message }] });
const NOT_SAVED = refuse(lm('media.api.notSaved'));
const GONE = refuse(lm('media.gone'));

async function publish(mosqueId: string, userId: string): Promise<SaveResult> {
  revalidatePath(`/m/${mosqueId}`);
  revalidatePath(`/m/${mosqueId}/media`);
  const r = await publishAfterSave(mosqueId, userId);
  return r.ok ? r : { ok: false, saved: true, issues: r.issues };
}

/** Shows or hides one photo or video on the screens, then publishes. */
export async function setInRotation(mosqueId: string, id: string, inRotation: boolean): Promise<SaveResult> {
  if (!isId(mosqueId) || !isId(id) || typeof inRotation !== 'boolean') return NOT_SAVED;
  const { user } = await requireMember(mosqueId);
  const sb = await createClient();
  const w = await sb.from('media').update({ in_rotation: inRotation }).eq('id', id).eq('mosque_id', mosqueId).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  return publish(mosqueId, user.id);
}

/**
 * Stores a new order in one database call (`reorder_media`, a single transaction): `ids` come
 * first in that order, any media not listed follow in their old order. Ids of other mosques are
 * not found (row-level security), which comes back as "gone" without changing anything.
 */
export async function reorderMedia(mosqueId: string, ids: unknown): Promise<SaveResult> {
  if (!isId(mosqueId) || !Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every(isId) || new Set(ids).size !== ids.length) return NOT_SAVED;
  const { user } = await requireMember(mosqueId);
  const sb = await createClient();
  const r = await sb.rpc('reorder_media', { p_mosque: mosqueId, p_ids: ids });
  if (r.error) return NOT_SAVED;
  if (r.data !== ids.length) return GONE;
  return publish(mosqueId, user.id);
}

/**
 * Removes one row and publishes. A video's phone-sized copy goes with it (the database cascades
 * the row; its stored file is removed here). When the publish succeeded (so no live snapshot lists
 * the files) and no other row of this mosque still uses the same file, the stored object goes too.
 * Objects are per owner (P2-R7), so another mosque's copy is never touched.
 */
export async function deleteMedia(mosqueId: string, id: string): Promise<SaveResult> {
  if (!isId(mosqueId) || !isId(id)) return NOT_SAVED;
  const { user } = await requireMember(mosqueId);
  const sb = await createClient();
  const found = await sb.from('media').select('sha256, ext').eq('id', id).eq('mosque_id', mosqueId).maybeSingle();
  if (found.error) return NOT_SAVED;
  if (!found.data) return GONE;
  const copies = await sb.from('media').select('sha256, ext').eq('variant_of', id).eq('mosque_id', mosqueId);
  if (copies.error) return NOT_SAVED;
  const files = [found.data as { sha256: string; ext: string }, ...((copies.data ?? []) as { sha256: string; ext: string }[])];

  const w = await sb.from('media').delete().eq('id', id).eq('mosque_id', mosqueId).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  const result = await publish(mosqueId, user.id);

  if (result.ok) for (const f of files) await removeObjectIfUnused(sb, mosqueId, f.sha256, f.ext);
  return result;
}
