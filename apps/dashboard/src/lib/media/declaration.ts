import { MAX_AUDIO_BYTES, MAX_IMAGE_BYTES, MAX_VARIANT_BYTES, MAX_VIDEO_BYTES } from './limits';

export type MediaDeclaration = {
  mosqueId: string;
  sha256: string;
  ext: 'jpg' | 'mp4' | 'mp3' | 'm4a';
  bytes: number;
  kind: 'image' | 'video' | 'audio';
  contentType: 'image/jpeg' | 'video/mp4' | 'audio/mpeg' | 'audio/mp4';
  /** Set when the file is the phone-sized copy of that original video. */
  variantOf: string | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the browser says it will upload: a hex SHA-256 and one of
 * - `jpg` (image/jpeg, at most 10 MB),
 * - `mp4` (video/mp4, at most 200 MB; at most 200 MB, also for the `variantOf` copy of an original video),
 * - `mp3` (audio/mpeg) or `m4a` (audio/mp4), at most 100 MB,
 * with a matching kind and content type. Null when anything is off.
 */
export function parseDeclaration(b: unknown): MediaDeclaration | null {
  if (!isObj(b)) return null;
  const { mosqueId, sha256, ext, bytes, kind, contentType, variantOf } = b;
  if (typeof mosqueId !== 'string' || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0) return null;
  if (variantOf !== undefined && variantOf !== null && (typeof variantOf !== 'string' || !UUID.test(variantOf))) return null;
  const variant = typeof variantOf === 'string' ? variantOf : null;
  if (variant !== null && !(ext === 'mp4' && kind === 'video')) return null;

  if (ext === 'jpg' && kind === 'image' && contentType === 'image/jpeg' && bytes <= MAX_IMAGE_BYTES) {
    return { mosqueId, sha256, ext, bytes, kind, contentType, variantOf: null };
  }
  if (ext === 'mp4' && kind === 'video' && contentType === 'video/mp4' && bytes <= (variant ? MAX_VARIANT_BYTES : MAX_VIDEO_BYTES)) {
    return { mosqueId, sha256, ext, bytes, kind, contentType, variantOf: variant };
  }
  if (kind === 'audio' && bytes <= MAX_AUDIO_BYTES) {
    if (ext === 'mp3' && contentType === 'audio/mpeg') return { mosqueId, sha256, ext, bytes, kind, contentType, variantOf: null };
    if (ext === 'm4a' && contentType === 'audio/mp4') return { mosqueId, sha256, ext, bytes, kind, contentType, variantOf: null };
  }
  return null;
}

export const mediaFile = (d: { sha256: string; ext: string }) => `${d.sha256}.${d.ext}`;
