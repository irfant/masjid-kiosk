import { getCloudDeps } from '@/lib/cloud';
import { json } from '@/lib/device-route';
import { mediaFile, parseDeclaration } from '@/lib/media/declaration';
import { MEDIA_URL_TTL_S } from '@/lib/media/limits';
import { lm } from '@/i18n/local';
import { fail, mediaRoute } from '@/lib/media/route';
import { mediaKey } from '@masjid/cloud';

/**
 * Step 3 of the upload: `{ mosqueId, sha256, ext, bytes, kind, contentType }` →
 * `{ exists: true }` when this mosque already has that file, else `{ url }`, a presigned PUT
 * (15 minutes) for `media/<mosque id>/<sha256>.<ext>` that only accepts the declared content type
 * and size. The key is always under the caller's own mosque (ruling P2-R7), so nobody can write
 * to another owner's object, and "exists" is never answered from storage or from other owners'
 * rows (P2-R6): that would tell a mosque which files others hold.
 */
export const POST = mediaRoute('presign', async ({ sb, body, mosqueId }) => {
  const d = parseDeclaration(body);
  if (!d) return fail(400, 'invalid_media', lm('media.api.badFile'));

  const have = await sb
    .from('media')
    .select('id')
    .eq('sha256', d.sha256)
    .eq('ext', d.ext)
    .eq('mosque_id', mosqueId)
    .limit(1);
  if (have.error) throw new Error('media lookup failed');
  if ((have.data ?? []).length > 0) return json(200, { exists: true });

  const { store, buckets } = getCloudDeps();
  const url = await store.presignPut(buckets.private, mediaKey(mosqueId, mediaFile(d)), d.contentType, MEDIA_URL_TTL_S, { contentLength: d.bytes });
  return json(200, { url });
});
