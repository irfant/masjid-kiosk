'use server';

import { revalidatePath } from 'next/cache';
import { lm } from '@/i18n/local';
import { requireMember } from '@/lib/access';
import { removeObjectIfUnused } from '@/lib/media/objects';
import { publishAfterSave } from '@/lib/publish';
import type { SaveResult } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';
import { parseAudioDraft } from './draft';

// Server actions of the Rekaman page. Each validates the untrusted input, writes through the
// caller's own RLS client scoped to the mosque (zero rows written = not saved), and only then
// publishes to the screens and phones. Any member (owners, editors, platform admins) may do them.
// The audio file itself is uploaded first (presign, PUT, complete: see /api/media/*), which
// answers with the media row's id.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const refuse = (message: ReturnType<typeof lm>, path = ''): SaveResult => ({ ok: false, saved: false, issues: [{ path, message }] });
const NOT_SAVED = refuse(lm('media.api.notSaved'));
const GONE = refuse(lm('media.gone'));
/** The media id is not one of this mosque's audio files (another mosque's, a photo, a video, or none). */
const BAD_MEDIA = refuse(lm('rekaman.err.media'));

async function publish(mosqueId: string, userId: string): Promise<SaveResult> {
  revalidatePath(`/m/${mosqueId}`);
  revalidatePath(`/m/${mosqueId}/rekaman`);
  const r = await publishAfterSave(mosqueId, userId);
  return r.ok ? r : { ok: false, saved: true, issues: r.issues };
}

/**
 * Adds a recording (no `id`; `mediaId` is the uploaded audio file) or changes the details of an
 * existing one (`id`; the file never changes), then publishes. `input` is `{ id?, mediaId?, draft }`.
 * A media id that is not this mosque's own audio is refused in plain words: the database also
 * refuses it (SQLSTATE 23514 from the audio_items trigger, 23503 from the foreign key).
 */
export async function saveAudioItem(mosqueId: string, input: unknown): Promise<SaveResult> {
  if (!isId(mosqueId) || !isObj(input)) return NOT_SAVED;
  const { id, mediaId } = input;
  if (id !== undefined && !isId(id)) return NOT_SAVED;
  if (id === undefined && mediaId === undefined) return refuse(lm('rekaman.v.media'), 'field.file');
  if (id === undefined && !isId(mediaId)) return BAD_MEDIA;
  const { user } = await requireMember(mosqueId);

  const v = parseAudioDraft(input.draft);
  if (!v.ok) return { ok: false, saved: false, issues: v.issues };

  const sb = await createClient();
  if (id === undefined) {
    const m = await sb.from('media').select('id, kind').eq('id', mediaId as string).eq('mosque_id', mosqueId).limit(1);
    if (m.error) return NOT_SAVED;
    const media = (m.data ?? [])[0] as { kind: string } | undefined;
    if (!media || media.kind !== 'audio') return BAD_MEDIA;
  }

  const w =
    id === undefined
      ? await sb.from('audio_items').insert({ ...v.row, mosque_id: mosqueId, media_id: mediaId }).select('id')
      : await sb.from('audio_items').update(v.row).eq('id', id).eq('mosque_id', mosqueId).select('id');
  if (w.error) return w.error.code === '23514' || w.error.code === '23503' ? BAD_MEDIA : NOT_SAVED;
  if (!w.data || w.data.length === 0) {
    if (id === undefined) return NOT_SAVED;
    // zero rows updated: the item is gone (or foreign), or the write was denied. Tell them apart.
    const exists = await sb.from('audio_items').select('id').eq('id', id).eq('mosque_id', mosqueId).maybeSingle();
    return exists.error || exists.data ? NOT_SAVED : GONE;
  }
  return publish(mosqueId, user.id);
}

/**
 * Deletes a recording and publishes. Its audio file (the media row) goes too unless another
 * recording of this mosque uses it, and its stored object once the publish succeeded and no
 * other row uses the same file.
 */
export async function deleteAudioItem(mosqueId: string, id: string): Promise<SaveResult> {
  if (!isId(mosqueId) || !isId(id)) return NOT_SAVED;
  const { user } = await requireMember(mosqueId);
  const sb = await createClient();

  const found = await sb.from('audio_items').select('media_id').eq('id', id).eq('mosque_id', mosqueId).maybeSingle();
  if (found.error) return NOT_SAVED;
  if (!found.data) return GONE;
  const mediaId = (found.data as { media_id: string }).media_id;

  const w = await sb.from('audio_items').delete().eq('id', id).eq('mosque_id', mosqueId).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;

  // the file goes with its last recording
  let file: { sha256: string; ext: string } | null = null;
  const still = await sb.from('audio_items').select('id').eq('media_id', mediaId).eq('mosque_id', mosqueId).limit(1);
  if (!still.error && (still.data ?? []).length === 0) {
    const m = await sb.from('media').select('sha256, ext').eq('id', mediaId).eq('mosque_id', mosqueId).maybeSingle();
    if (!m.error && m.data) {
      const d = await sb.from('media').delete().eq('id', mediaId).eq('mosque_id', mosqueId).select('id');
      if (!d.error && d.data && d.data.length > 0) file = m.data as { sha256: string; ext: string };
    }
  }

  const result = await publish(mosqueId, user.id);
  if (result.ok && file) await removeObjectIfUnused(sb, mosqueId, file.sha256, file.ext);
  return result;
}
