import 'server-only';
import { publishMosque } from '@masjid/cloud';
import { getCloudDeps } from '@/lib/cloud';
import { lt, type Issue } from '@/lib/save-result';

export type PublishOutcome = { ok: true; version: number } | { ok: false; issues: Issue[] };

/**
 * Publishes a mosque's saved content to its screens with the service client, as `userId`. Call it
 * only after the change was saved through the user's own (RLS) client. Never throws: a failure
 * comes back as plain-language issues, and the screens keep their previous version.
 */
export async function publishAfterSave(mosqueId: string, userId: string): Promise<PublishOutcome> {
  try {
    const r = await publishMosque(getCloudDeps(), mosqueId, userId);
    return r.ok ? { ok: true, version: r.version } : { ok: false, issues: r.issues };
  } catch {
    return {
      ok: false,
      issues: [
        {
          path: 'publish',
          message: lt(
            'Layar belum bisa dihubungi. Layar tetap menampilkan versi sebelumnya. Simpan sekali lagi sebentar lagi.',
            'The screens could not be reached. They keep showing the previous version. Please save again shortly.',
          ),
        },
      ],
    };
  }
}
