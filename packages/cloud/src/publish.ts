import type { Snapshot } from '@masjid/core';
import type { CloudDb } from './cloud-db';
import type { ObjectStore } from './object-store';
import { buildSnapshot, SnapshotBuildError, type SnapshotIssue } from './snapshot-builder';
import type { MosqueContent, PublishedMedia } from './types';

export type CloudBuckets = { public: string; private: string };

export type PublishDeps = {
  db: CloudDb;
  store: ObjectStore;
  now: () => Date;
  buckets: CloudBuckets;
};

export type PublishResult = { ok: true; version: number } | { ok: false; issues: SnapshotIssue[] };

/** masjid-private/snapshots/<mosque_id>/<version>.json */
export const snapshotKey = (mosqueId: string, version: number) => `snapshots/${mosqueId}/${version}.json`;
/** masjid-public/v/<public_key>.json, body {"version":<int>} */
export const versionFileKey = (publicKey: string) => `v/${publicKey}.json`;
/**
 * masjid-private/media/<owner>/<sha256>.<ext>, where owner is the mosque id or `platform`. Keys are
 * per owner (ruling P2-R7): a mosque can only ever write under its own prefix, so it cannot
 * overwrite another's file even if it knows the hash. `file` is the snapshot's `<sha256>.<ext>`.
 */
export const mediaKey = (owner: string | null, file: string) => `media/${owner ?? 'platform'}/${file}`;

const versionFileBody = (version: number) => JSON.stringify({ version });

const STORAGE_ISSUE: SnapshotIssue = {
  path: 'publish',
  message: {
    id: 'Gagal mengirim ke layar karena penyimpanan tidak dapat dihubungi. Konten lama tetap tampil. Coba lagi sebentar lagi.',
    en: 'Could not send to the screens because storage could not be reached. The previous content stays on screen. Please try again shortly.',
  },
};

/** The snapshot is published but the screens may not have been told (version file or record failed). */
const NOT_ANNOUNCED_ISSUE: SnapshotIssue = {
  path: 'publish',
  message: {
    id: 'Konten tersimpan, tetapi layar belum tentu diberi tahu tentang versi baru. Simpan sekali lagi untuk mengirim ulang.',
    en: 'The content was saved, but the screens may not have been told about the new version. Save once more to send it again.',
  },
};

/** Rounds of "write the version file, re-read the published version" before giving up. */
export const VERSION_FILE_ROUNDS = 5;

const UNKNOWN_MOSQUE: SnapshotIssue = {
  path: 'mosque',
  message: { id: 'Masjid tidak ditemukan.', en: 'The mosque was not found.' },
};

type FileSection = 'logo' | 'photos' | 'audio';

/**
 * Every media file a snapshot references (logo first, then photos with their phone variants in
 * order, then recordings), without repeats.
 */
function snapshotFiles(s: Snapshot): { file: string; section: FileSection }[] {
  const out = new Map<string, FileSection>();
  const add = (file: string, section: FileSection) => {
    if (!out.has(file)) out.set(file, section);
  };
  if (s.mosque.logo) add(s.mosque.logo, 'logo');
  for (const p of s.content.photos) {
    add(p.file, 'photos');
    if (p.phone) add(p.phone, 'photos');
  }
  for (const a of s.content.audio) add(a.file, 'audio');
  return [...out].map(([file, section]) => ({ file, section }));
}

function missingFileIssue(label: string, section: FileSection): SnapshotIssue {
  if (section === 'audio') {
    return {
      path: 'content.audio',
      message: {
        id: `Berkas rekaman "${label}" belum terunggah lengkap. Unggah ulang atau hapus rekamannya.`,
        en: `The recording file "${label}" has not finished uploading. Upload it again or remove the recording.`,
      },
    };
  }
  return section === 'logo'
    ? {
        path: 'mosque.logo',
        message: {
          id: 'Berkas logo masjid belum terunggah lengkap. Unggah ulang logonya.',
          en: 'The mosque logo file has not finished uploading. Please upload the logo again.',
        },
      }
    : {
        path: 'content.photos',
        message: {
          id: `Berkas "${label}" belum terunggah lengkap. Unggah ulang atau hapus dari daftar foto dan video.`,
          en: `The file "${label}" has not finished uploading. Upload it again or remove it from the photos and videos.`,
        },
      };
}

/** Checks that every referenced media file is stored with the size its media row says. */
async function checkMedia(
  deps: PublishDeps,
  content: MosqueContent,
  snapshot: Snapshot,
): Promise<{ media: PublishedMedia[]; issues: SnapshotIssue[] }> {
  const rowByFile = new Map([...content.media, ...content.audio.map((a) => a.media)].map((m) => [`${m.sha256}.${m.ext}`, m]));
  const checked = await Promise.all(
    snapshotFiles(snapshot).map(async ({ file, section }) => {
      const row = rowByFile.get(file);
      const key = row ? mediaKey(row.mosque_id, file) : null;
      const head = key ? await deps.store.head(deps.buckets.private, key) : null;
      const ok = !!row && !!head && head.bytes === row.bytes;
      return {
        media: row && key ? { file, sha256: row.sha256, bytes: row.bytes, key } : null,
        issue: ok ? null : missingFileIssue(row?.name || file, section),
      };
    }),
  );
  return {
    media: checked.flatMap((c) => (c.media ? [c.media] : [])),
    issues: checked.flatMap((c) => (c.issue ? [c.issue] : [])),
  };
}

/**
 * Builds and publishes a mosque's snapshot. Order matters for devices:
 *   1. build and validate (nothing allocated or written on failure);
 *   2. check every media file exists in storage (publish never uploads media);
 *   3. allocate a version number;
 *   4. write the private snapshot, then the public version file LAST;
 *   5. record the publish (devices' sync follows content_versions.version);
 *   6. converge: write the version file with the published version from the database and read
 *      it back, until they agree (at most VERSION_FILE_ROUNDS). Overlapping publishes can land
 *      their storage writes and database records in any order; every publish ends with a write
 *      made after its own record, of a version whose snapshot exists, so the last write is the
 *      newest published version.
 * A failure before 5 leaves the previous version live and records last_error. A number taken in
 * step 3 and never published is simply skipped. A failure in 5 or 6 records last_error and
 * returns an issue: the version file then names a version whose snapshot exists, but screens may
 * lag until the next publish. The version file never names a snapshot that was not written.
 * Throws only when even last_error cannot be recorded.
 */
export async function publishMosque(deps: PublishDeps, mosqueId: string, actor: string | null): Promise<PublishResult> {
  const { db, store, buckets } = deps;
  // `now` is this attempt's start: it timestamps last_error so an older attempt finishing later
  // does not clear a newer attempt's error.
  const now = deps.now();
  const refuse = async (issues: SnapshotIssue[]): Promise<PublishResult> => {
    await db.recordPublishError(mosqueId, JSON.stringify(issues), now);
    return { ok: false, issues };
  };

  const content = await db.loadMosqueContent(mosqueId, now);
  const publicKey = content ? await db.mosquePublicKey(mosqueId) : null;
  if (!content || !publicKey) return { ok: false, issues: [UNKNOWN_MOSQUE] };

  let draft: Snapshot;
  try {
    // The real number is only taken once the content is known to be publishable.
    draft = buildSnapshot(content, 0, now);
  } catch (e) {
    if (e instanceof SnapshotBuildError) return refuse(e.issues);
    throw e;
  }

  let media: PublishedMedia[];
  try {
    const checked = await checkMedia(deps, content, draft);
    if (checked.issues.length > 0) return refuse(checked.issues);
    media = checked.media;
  } catch {
    return refuse([STORAGE_ISSUE]);
  }

  const version = await db.nextVersion(mosqueId);
  try {
    await store.put(buckets.private, snapshotKey(mosqueId, version), JSON.stringify({ ...draft, version }), 'application/json');
    await store.put(buckets.public, versionFileKey(publicKey), versionFileBody(version), 'application/json', 'no-cache');
  } catch {
    return refuse([STORAGE_ISSUE]);
  }

  let converged = false;
  try {
    let target = await db.recordPublish(mosqueId, version, actor, media, now);
    for (let round = 0; round < VERSION_FILE_ROUNDS && !converged; round++) {
      await store.put(buckets.public, versionFileKey(publicKey), versionFileBody(target), 'application/json', 'no-cache');
      const current = (await db.publishedState(mosqueId))?.version ?? target;
      if (current === target) converged = true;
      else target = current; // a newer publish was recorded meanwhile: write its number
    }
  } catch {
    converged = false;
  }
  if (!converged) return refuse([NOT_ANNOUNCED_ISSUE]);
  return { ok: true, version };
}

/**
 * Reads content_versions.last_error for display: the JSON issue list publishMosque stores, or
 * any other text as a single issue in both languages.
 */
export function parsePublishError(lastError: string | null): SnapshotIssue[] {
  if (!lastError) return [];
  try {
    const v = JSON.parse(lastError) as unknown;
    if (
      Array.isArray(v) &&
      v.every(
        (i) =>
          i && typeof i === 'object' && typeof i.path === 'string' &&
          i.message && typeof i.message.id === 'string' && typeof i.message.en === 'string',
      )
    ) {
      return v as SnapshotIssue[];
    }
  } catch {
    // plain text
  }
  return [{ path: '', message: { id: lastError, en: lastError } }];
}
