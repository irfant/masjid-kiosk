// Browser-side preparation of uploads: photos are resized on a canvas (long side at most 1920 px,
// JPEG quality 0.82) and the SHA-256 is computed over the final bytes. Videos are only checked
// (MP4, at most 200 MB); there is no transcoding. No server-only imports: this runs in the browser.
import type { LocalText } from '@masjid/core';
import { lm } from '@/i18n/local';
import { MAX_IMAGE_PX, MAX_VIDEO_BYTES } from './media/limits';

export const JPEG_QUALITY = 0.82;

const MB = 1024 * 1024;

/** Scales (width, height) down to fit `max` on the long side, keeping the aspect ratio; never enlarges. */
export function fitWithin(width: number, height: number, max = MAX_IMAGE_PX): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const k = max / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export type MediaCheck = { ok: true; kind: 'image' | 'video' } | { ok: false; message: LocalText };

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Is this file acceptable? Video: MP4 up to 200 MB. Image: JPEG, PNG or WebP (the browser decodes it). */
export function checkMediaFile(f: { type: string; size: number; name: string }): MediaCheck {
  if (f.type.startsWith('video/')) {
    if (f.type !== 'video/mp4') {
      return { ok: false, message: lm('media.err.videoType') };
    }
    if (f.size > MAX_VIDEO_BYTES) {
      return { ok: false, message: lm('media.err.videoSize', { mb: MAX_VIDEO_BYTES / MB }) };
    }
    return { ok: true, kind: 'video' };
  }
  if (IMAGE_TYPES.has(f.type)) return { ok: true, kind: 'image' };
  return { ok: false, message: lm('media.err.fileType') };
}

/** Decoding and encoding, injectable so the sizing logic can be tested without a browser. */
export type ImageIo = {
  decode(file: Blob): Promise<{ width: number; height: number }>;
  encode(file: Blob, size: { width: number; height: number }, quality: number): Promise<Blob>;
};

/** The browser implementation: EXIF orientation applied while decoding, drawn on a canvas, encoded as JPEG. */
export const browserImageIo: ImageIo = {
  async decode(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  },
  async encode(file, size, quality) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas unavailable');
      // JPEG has no alpha: transparent PNG/WebP pixels would turn black, so paint white first.
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, size.width, size.height);
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality),
      );
    } finally {
      bmp.close();
    }
  },
};

/** The photo as a JPEG of at most 1920 px on the long side (always re-encoded, which also drops EXIF such as GPS). */
export async function resizeImage(file: Blob, io: ImageIo = browserImageIo): Promise<{ blob: Blob; width: number; height: number }> {
  const src = await io.decode(file);
  const size = fitWithin(src.width, src.height);
  const blob = await io.encode(file, size, JPEG_QUALITY);
  return { blob, ...size };
}

/** Lower-case hex SHA-256 of the bytes (WebCrypto). */
export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
