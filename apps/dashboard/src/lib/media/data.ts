import 'server-only';
import { mediaKey } from '@masjid/cloud';
import { getCloudDeps } from '@/lib/cloud';
import { createClient } from '@/lib/supabase/server';
import { MEDIA_URL_TTL_S } from './limits';

export type MediaItem = {
  id: string;
  kind: 'image' | 'video';
  name: string;
  place_id: string;
  credit: string;
  licence: string;
  in_rotation: boolean;
  /** Videos only: whether a phone-sized copy was made, so the video also plays on worshippers' phones. */
  phoneVariant: boolean;
  /** A short-lived (15 minute) signed URL of the stored file, made for this render. */
  url: string;
};

/**
 * The mosque's own photos and videos in screen order, read as the signed-in user (RLS), each with
 * a signed URL. Recordings (audio) and the phone-sized copies of videos are not part of this list.
 */
export async function listMedia(mosqueId: string): Promise<MediaItem[]> {
  const sb = await createClient();
  const [r, copies] = await Promise.all([
    sb
      .from('media')
      .select('id, kind, sha256, ext, name, place_id, credit, licence, in_rotation')
      .eq('mosque_id', mosqueId)
      .in('kind', ['image', 'video'])
      .is('variant_of', null)
      .order('sort')
      .order('created_at'),
    sb.from('media').select('variant_of').eq('mosque_id', mosqueId).not('variant_of', 'is', null),
  ]);
  if (r.error) throw new Error(`media: list failed (${r.error.code ?? 'unknown'})`);
  if (copies.error) throw new Error(`media: list failed (${copies.error.code ?? 'unknown'})`);
  const withCopy = new Set(((copies.data ?? []) as { variant_of: string }[]).map((c) => c.variant_of));
  const { store, buckets } = getCloudDeps();
  return Promise.all(
    ((r.data ?? []) as (Omit<MediaItem, 'url' | 'phoneVariant'> & { sha256: string; ext: string })[]).map(async ({ sha256, ext, ...m }) => ({
      ...m,
      phoneVariant: withCopy.has(m.id),
      url: await store.presignGet(buckets.private, mediaKey(mosqueId, `${sha256}.${ext}`), MEDIA_URL_TTL_S),
    })),
  );
}
