import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildSnapshot, mediaKey, SIGNED_URL_TTL_S, SnapshotBuildError, type SnapshotIssue } from '@masjid/cloud';
import type { Snapshot } from '@masjid/core';
import { getCloudDeps } from '@/lib/cloud';
import { createClient } from '@/lib/supabase/server';

// The TV preview: the hub's screen bundle (apps/screen/dist), served by the dashboard under
// /preview/<mosque id>/ with its API answered from the database. Every route checks
// requireMember first; only then does this module read with the service role.

/** apps/screen/dist (build it with `node apps/screen/build.mjs`); MASJID_SCREEN_DIST overrides. */
export const screenDist = () => process.env.MASJID_SCREEN_DIST || join(process.cwd(), '..', 'screen', 'dist');

/** apps/phone/dist (build it with `corepack pnpm@9.15.0 --filter @masjid/phone build`); MASJID_PHONE_DIST overrides. */
export const phoneDist = () => process.env.MASJID_PHONE_DIST || join(process.cwd(), '..', 'phone', 'dist');

const origin = (u: string | undefined): string | null => {
  try {
    return u ? new URL(u).origin : null;
  } catch {
    return null;
  }
};

/**
 * A strict Content-Security-Policy for the preview: the page may only load its own bundle and call
 * its own API; photos and videos may come from the storage origin the signed URLs point at
 * (S3_ENDPOINT; locally also the Supabase URL). Only the dashboard itself may frame it.
 */
export function previewCsp(): string {
  const storage = [...new Set([origin(process.env.S3_ENDPOINT), origin(process.env.NEXT_PUBLIC_SUPABASE_URL)].filter(Boolean))].join(' ');
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    `img-src 'self' data: ${storage}`.trim(),
    `media-src 'self' ${storage}`.trim(),
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/** Headers of every preview response: never cached, strict CSP. */
export const NO_STORE = { 'cache-control': 'no-store' } as const;
export const previewHeaders = (extra: Record<string, string> = {}): Record<string, string> => ({
  ...NO_STORE,
  'content-security-policy': previewCsp(),
  ...extra,
});

/** A built page's index.html (the TV's by default, or the phone's) with the API base pointing at this mosque's preview, or null when not built. */
export async function previewHtml(mosqueId: string, dist: string = screenDist()): Promise<string | null> {
  let html: string;
  try {
    html = await readFile(join(dist, 'index.html'), 'utf8');
  } catch {
    return null;
  }
  // mosqueId is a UUID (requireMember refuses anything else), so it needs no escaping.
  const meta = `<meta name="masjid-api-base" content="/preview/${mosqueId}">`;
  const re = /<meta\s+name="masjid-api-base"\s+content="[^"]*"\s*\/?>/;
  return re.test(html) ? html.replace(re, meta) : html.replace(/<head>/i, `<head>\n${meta}`);
}

const ASSET = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/; // hashes are base64url: a segment may start with - or _
const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  svg: 'image/svg+xml',
  png: 'image/png',
};

/** A file directly inside dist/assets (no paths; the TV's by default, or the phone's), with its content type, or null. */
export async function previewAsset(file: string, dist: string = screenDist()): Promise<{ body: Uint8Array; type: string } | null> {
  if (!ASSET.test(file)) return null;
  const type = TYPES[file.slice(file.lastIndexOf('.') + 1).toLowerCase()];
  if (!type) return null;
  try {
    return { body: new Uint8Array(await readFile(join(dist, 'assets', file))), type };
  } catch {
    return null;
  }
}

const QURAN_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** A JSON file of the phone's Quran data (dist/quran/index.json or dist/quran/surah/NNN.json), or null. */
export async function previewQuranFile(path: string[]): Promise<Uint8Array | null> {
  const joined = path.join('/');
  if (!(joined === 'index.json' || /^surah\/\d{3}\.json$/.test(joined)) || !path.every((p) => QURAN_SEGMENT.test(p))) return null;
  try {
    return new Uint8Array(await readFile(join(phoneDist(), 'quran', ...path)));
  } catch {
    return null;
  }
}

/**
 * The snapshot the screens would get if the mosque published now: built live from the database
 * with buildSnapshot, numbered with the current published version (0 = never published), so
 * changes that are saved but not yet published show too.
 */
export async function previewSnapshot(mosqueId: string): Promise<{ ok: true; snapshot: Snapshot } | { ok: false; issues: SnapshotIssue[] } | null> {
  const deps = getCloudDeps();
  const now = deps.now();
  const [content, published] = await Promise.all([deps.db.loadMosqueContent(mosqueId, now), deps.db.publishedState(mosqueId)]);
  if (!content) return null;
  try {
    return { ok: true, snapshot: buildSnapshot(content, published?.version ?? 0, now) };
  } catch (e) {
    if (e instanceof SnapshotBuildError) return { ok: false, issues: e.issues };
    throw e;
  }
}

export async function previewVersion(mosqueId: string): Promise<number> {
  return (await getCloudDeps().db.publishedState(mosqueId))?.version ?? 0;
}

const FILE = /^([0-9a-f]{64})\.(jpg|jpeg|png|webp|mp4|mp3|m4a)$/;

/**
 * A signed URL (900 s) for a media file of this mosque or of the platform, or null. The row is
 * looked up through the user's own RLS client, limited to this mosque and the platform.
 */
export async function previewMediaUrl(mosqueId: string, file: string): Promise<string | null> {
  const m = FILE.exec(file);
  if (!m) return null;
  const sb = await createClient();
  const r = await sb
    .from('media')
    .select('mosque_id')
    .eq('sha256', m[1]!)
    .eq('ext', m[2]!)
    .or(`mosque_id.eq.${mosqueId},mosque_id.is.null`);
  if (r.error) throw new Error(`preview media lookup failed (${r.error.code ?? 'unknown'})`);
  const rows = (r.data ?? []) as { mosque_id: string | null }[];
  const row = rows.find((x) => x.mosque_id === mosqueId) ?? rows.find((x) => x.mosque_id === null);
  if (!row) return null;
  const { store, buckets } = getCloudDeps();
  return store.presignGet(buckets.private, mediaKey(row.mosque_id, file), SIGNED_URL_TTL_S);
}
