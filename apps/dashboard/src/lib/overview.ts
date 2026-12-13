import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { MosqueForPrayer, SettingsForPrayer } from './prayer-times';

export type OverviewMosque = MosqueForPrayer & { lang_primary: 'id' | 'en'; lang_secondary: 'id' | 'en' | null };
export type OverviewScreen = { id: string; key: string; name_id: string; name_en: string };
export type OverviewDevice = {
  id: string;
  screen_id: string | null;
  role: 'hub' | 'player';
  name: string;
  last_heartbeat_at: string | null;
  last_version: number | null;
};
export type PublishState = { version: number; published_at: string | null; last_error: string | null };

export type Overview = {
  mosque: OverviewMosque;
  settings: SettingsForPrayer | null;
  publish: PublishState;
  screens: OverviewScreen[];
  devices: OverviewDevice[];
};

export { isOnline, ONLINE_WINDOW_MS } from './online';

function must<T>(what: string, r: { data: T; error: { code?: string } | null }): T {
  if (r.error) throw new Error(`overview: ${what} failed (${r.error.code ?? 'unknown'})`);
  return r.data;
}

/** Everything the overview shows, read as the signed-in user (RLS). Devices: explicit columns only. */
export async function loadOverview(mosqueId: string): Promise<Overview | null> {
  const sb = await createClient();
  const [mosque, settings, publish, screens, devices] = await Promise.all([
    sb.from('mosques').select('id, name, place, lat, lng, timezone, lang_primary, lang_secondary').eq('id', mosqueId).maybeSingle(),
    sb.from('mosque_settings').select('prayer, iqamah, jumuah').eq('mosque_id', mosqueId).maybeSingle(),
    sb.from('content_versions').select('version, published_at, last_error').eq('mosque_id', mosqueId).maybeSingle(),
    sb.from('screens').select('id, key, name_id, name_en').eq('mosque_id', mosqueId).order('created_at').order('key'),
    sb
      .from('devices')
      .select('id, screen_id, role, name, last_heartbeat_at, last_version')
      .eq('mosque_id', mosqueId)
      .is('revoked_at', null)
      .not('paired_at', 'is', null)
      .order('paired_at'),
  ]);
  const m = must('mosque', mosque) as OverviewMosque | null;
  if (!m) return null;
  return {
    mosque: m,
    settings: must('settings', settings) as SettingsForPrayer | null,
    publish: (must('publish state', publish) as PublishState | null) ?? { version: 0, published_at: null, last_error: null },
    screens: (must('screens', screens) ?? []) as OverviewScreen[],
    devices: (must('devices', devices) ?? []) as OverviewDevice[],
  };
}
