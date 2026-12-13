import 'server-only';
import { mediaKey } from '@masjid/cloud';
import { getCloudDeps } from '@/lib/cloud';
import type { createClient } from '@/lib/supabase/server';

/**
 * Removes the stored object of `<sha256>.<ext>` unless another row of this mosque still uses the
 * same file. Objects are per owner (P2-R7), so another mosque's copy is never touched. Call it
 * only after the publish succeeded (so no live snapshot lists the file). Never throws.
 */
export async function removeObjectIfUnused(sb: Awaited<ReturnType<typeof createClient>>, mosqueId: string, sha256: string, ext: string): Promise<void> {
  try {
    const others = await sb.from('media').select('id').eq('mosque_id', mosqueId).eq('sha256', sha256).eq('ext', ext).limit(1);
    if (!others.error && (others.data ?? []).length === 0) {
      const { store, buckets } = getCloudDeps();
      await store.delete(buckets.private, mediaKey(mosqueId, `${sha256}.${ext}`));
    }
  } catch (e) {
    console.error(`media delete: object not removed: ${e instanceof Error ? e.message : 'unknown error'}`);
  }
}
