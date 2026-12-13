import 'server-only';
import { bounded, LIST_STEP, type Bounded } from '@/lib/paging';
import { createClient } from '@/lib/supabase/server';
import type { AudioKind } from './draft';

// What the Rekaman page reads, as the signed-in user (RLS), scoped to the mosque.

export type AudioListItem = {
  id: string;
  kind: AudioKind;
  title_id: string;
  title_en: string;
  speaker: string;
  date: string | null;
  duration_s: number | null;
};

type Row = Omit<AudioListItem, 'duration_s'> & { media: { duration_s: number | null } | null };

/** The mosque's newest `limit` recordings (by date, then when they were added), and whether there are more. */
export async function listAudio(mosqueId: string, limit = LIST_STEP): Promise<Bounded<AudioListItem>> {
  const sb = await createClient();
  const r = await sb
    .from('audio_items')
    .select('id, kind, title_id, title_en, speaker, date, media:media(duration_s)')
    .eq('mosque_id', mosqueId)
    .order('date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .order('id')
    .limit(limit + 1);
  if (r.error) throw new Error(`audio: list failed (${r.error.code ?? 'unknown'})`);
  const rows = ((r.data ?? []) as unknown as Row[]).map(({ media, ...a }) => ({ ...a, duration_s: media?.duration_s ?? null }));
  return bounded(rows, limit);
}
