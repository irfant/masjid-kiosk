import { mediaKey } from '@masjid/cloud';
import { getCloudDeps } from '@/lib/cloud';
import { lm } from '@/i18n/local';
import { json } from '@/lib/device-route';
import { mediaFile, parseDeclaration } from '@/lib/media/declaration';
import { publishAfterSave } from '@/lib/publish';
import { fail, mediaRoute } from '@/lib/media/route';

const LIMITS = { name: 120, place: 120, credit: 200, licence: 120 } as const;
const dim = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 20000 ? v : null);
/** A recording's length in whole seconds; null when missing or not plausible (at most 24 hours). */
const seconds = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 86_400 ? v : null);

/** A trimmed string of at most `max` characters; null when it is not a string or too long. */
function text(v: unknown, max: number): string | null {
  if (v === undefined) return '';
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length <= max ? s : null;
}

/**
 * Step 5 of the upload: the file was PUT; check the stored object (under this mosque's own key) has the declared size and hashes to the declared sha256 (otherwise it is deleted),
 * add the media row through the user's own RLS client, and publish. Credit and licence are
 * required unless the mosque owns the photo; recordings (audio) and phone-sized copies of a video
 * (`variantOf`) need none and are never in the TV rotation.
 *
 * A recording that this mosque already holds is reused (its row id comes back) instead of being
 * refused, so a retry after a failed save of the recording's details does not dead-end. A
 * recording is only published once its details are saved (the audio actions do that).
 */
export const POST = mediaRoute('complete', async ({ sb, user, body, mosqueId }) => {
  const d = parseDeclaration(body);
  if (!d) return fail(400, 'invalid_media', lm('media.api.badFile'));

  const name = text(body.name, LIMITS.name);
  const placeId = text(body.place_id, LIMITS.place);
  const placeEn = text(body.place_en, LIMITS.place);
  const credit = text(body.credit, LIMITS.credit);
  const licence = text(body.licence, LIMITS.licence);
  if (name === null || placeId === null || placeEn === null || credit === null || licence === null) {
    return fail(400, 'invalid_text', lm('media.api.tooLong'));
  }
  const plain = d.kind === 'audio' || d.variantOf !== null; // no photo credit, never in the TV rotation
  if ((!plain && typeof body.ownPhoto !== 'boolean') || (body.in_rotation !== undefined && typeof body.in_rotation !== 'boolean')) {
    return fail(400, 'invalid_request', lm('media.api.json'));
  }
  const own = plain || body.ownPhoto === true;
  if (!own && (credit === '' || licence === '')) {
    return fail(400, 'credit_required', lm('media.creditRequired'));
  }

  const { store, buckets } = getCloudDeps();
  // Only this mosque's own prefix is ever looked at (P2-R7): what other owners hold is invisible here.
  const key = mediaKey(mosqueId, mediaFile(d));
  const head = await store.head(buckets.private, key);
  if (!head) {
    return fail(400, 'not_uploaded', lm('media.api.notUploaded'));
  }
  if (head.bytes !== d.bytes) {
    return fail(400, 'size_mismatch', lm('media.api.sizeMismatch'));
  }

  if (d.variantOf) {
    // the original must be one of this mosque's own videos that is not a copy itself (the database checks it too)
    const o = await sb.from('media').select('id, kind, variant_of').eq('id', d.variantOf).eq('mosque_id', mosqueId).limit(1);
    if (o.error) throw new Error('media lookup failed');
    const orig = (o.data ?? [])[0] as { kind: string; variant_of: string | null } | undefined;
    if (!orig || orig.kind !== 'video' || orig.variant_of !== null) return fail(400, 'invalid_variant', lm('media.api.variantInvalid'));
  }

  const dup = await sb.from('media').select('id').eq('mosque_id', mosqueId).eq('sha256', d.sha256).eq('ext', d.ext).limit(1);
  if (dup.error) throw new Error('media lookup failed');
  const have = (dup.data ?? [])[0] as { id: string } | undefined;
  if (have) {
    if (d.kind === 'audio') return json(200, { ok: true, id: have.id, reused: true });
    return fail(409, 'duplicate', lm('media.api.duplicate'));
  }

  // The bytes must be the ones named by the hash: a same-size upload of other content is discarded.
  // Safe to delete: only this mosque can write this key, and no row of this mosque uses it yet.
  const actual = await store.sha256(buckets.private, key);
  if (actual === null) return fail(400, 'not_uploaded', lm('media.api.notUploaded'));
  if (actual !== d.sha256) {
    await store.delete(buckets.private, key).catch(() => {});
    return fail(400, 'hash_mismatch', lm('media.api.hashMismatch'));
  }

  const last = await sb.from('media').select('sort').eq('mosque_id', mosqueId).order('sort', { ascending: false }).limit(1);
  if (last.error) throw new Error('media lookup failed');
  const sort = ((last.data ?? [])[0] as { sort: number } | undefined)?.sort ?? -1;

  const ins = await sb
    .from('media')
    .insert({
      mosque_id: mosqueId,
      kind: d.kind,
      sha256: d.sha256,
      ext: d.ext,
      bytes: d.bytes,
      width: dim(body.width),
      height: dim(body.height),
      duration_s: d.kind === 'audio' ? seconds(body.duration_s) : null,
      variant_of: d.variantOf,
      name,
      place_id: placeId,
      place_en: placeEn,
      credit: own ? '' : credit,
      licence: own ? '' : licence,
      in_rotation: plain ? false : (body.in_rotation ?? true),
      sort: sort + 1,
    })
    .select('id');
  // the unique indexes (owner, sha256, ext) and (variant_of) catch a concurrent duplicate
  if (ins.error?.code === '23505') return fail(409, 'duplicate', lm('media.api.duplicate'));
  if (ins.error?.code === '23514') return fail(400, 'invalid_variant', lm('media.api.variantInvalid'));
  if (ins.error || !ins.data || ins.data.length === 0) {
    return fail(500, 'not_saved', lm('media.api.notSaved'));
  }
  const id = (ins.data[0] as { id: string }).id;

  if (d.kind === 'audio') return json(200, { ok: true, id });
  const r = await publishAfterSave(mosqueId, user.id);
  return json(200, r.ok ? { ok: true, version: r.version, id } : { ok: false, saved: true, issues: r.issues, id });
});
