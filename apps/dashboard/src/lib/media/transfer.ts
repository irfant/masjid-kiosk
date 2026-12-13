// Browser-only: the three steps of a media upload (presign, PUT, complete), shared by the photo
// and video uploader and the recordings form. The server checks every declaration again.
import { getT, type Lang } from '@/i18n';
import type { MediaDeclaration } from './declaration';

/** Thrown for a failure that already has a message for the person. */
export class UploadError extends Error {}

/** What the browser declares about a file; the server parses it with `parseDeclaration`. */
export type Declared = Omit<MediaDeclaration, 'variantOf'> & { variantOf?: string };

/** PUTs the bytes to the presigned URL, reporting progress (fetch cannot report upload progress). */
function put(url: string, blob: Blob, type: string, onPct: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`PUT ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('network'));
    xhr.onabort = () => reject(new Error('network'));
    xhr.send(blob);
  });
}

async function api(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, json };
}

/**
 * Uploads `blob` as declared: asks the server for a signed URL (skipped when the mosque already
 * has the file), PUTs the bytes, then asks the server to add the row (`complete`, with `extra`
 * such as the name). Resolves with the server's answer (`{ ok, version?, id, ... }`); throws an
 * `UploadError` with a message in `lang` otherwise.
 */
export async function uploadBlob(
  blob: Blob,
  decl: Declared,
  extra: Record<string, unknown>,
  lang: Lang,
  on: { uploading?: (pct: number) => void; saving?: () => void } = {},
): Promise<Record<string, unknown>> {
  const t = getT(lang);
  const failure = (r: { status: number; json: Record<string, unknown> }) => {
    const m = r.json.message as { id?: string; en?: string } | undefined;
    return new UploadError(r.status === 429 ? t('media.fail.rate') : (m?.[lang] ?? t('media.fail.generic')));
  };

  const p = await api('/api/media/presign', decl);
  if (p.status !== 200) throw failure(p);
  if (typeof p.json.url === 'string') {
    on.uploading?.(0);
    try {
      await put(p.json.url, blob, decl.contentType, (pct) => on.uploading?.(pct));
    } catch {
      throw new UploadError(t('media.fail.network'));
    }
  }

  on.saving?.();
  const c = await api('/api/media/complete', { ...decl, ...extra });
  if (c.status !== 200) throw failure(c);
  return c.json;
}
