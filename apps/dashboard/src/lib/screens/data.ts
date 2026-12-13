import 'server-only';
import { createClient } from '@/lib/supabase/server';

// What the Layar page reads, as the signed-in user (RLS). Devices: explicit columns, never
// token_hash (which signed-in users cannot read anyway).

export type ScreenItem = { id: string; key: string; name_id: string; name_en: string };
export type DeviceItem = {
  id: string;
  screen_id: string | null;
  role: 'hub' | 'player';
  name: string;
  paired_at: string | null;
  last_heartbeat_at: string | null;
  last_version: number | null;
  software_version: string | null;
  health: unknown;
};
export type ScreensPage = { mosque: { name: string; timezone: string }; screens: ScreenItem[]; devices: DeviceItem[]; published: number };

function must<T>(what: string, r: { data: T; error: { code?: string } | null }): T {
  if (r.error) throw new Error(`screens: ${what} failed (${r.error.code ?? 'unknown'})`);
  return r.data;
}

export async function loadScreensPage(mosqueId: string): Promise<ScreensPage | null> {
  const sb = await createClient();
  const [mosque, screens, devices, version] = await Promise.all([
    sb.from('mosques').select('name, timezone').eq('id', mosqueId).maybeSingle(),
    sb.from('screens').select('id, key, name_id, name_en').eq('mosque_id', mosqueId).order('created_at').order('key'),
    sb
      .from('devices')
      .select('id, screen_id, role, name, paired_at, last_heartbeat_at, last_version, software_version, health')
      .eq('mosque_id', mosqueId)
      .is('revoked_at', null)
      .not('paired_at', 'is', null)
      .order('paired_at'),
    sb.from('content_versions').select('version').eq('mosque_id', mosqueId).maybeSingle(),
  ]);
  const m = must('mosque', mosque) as { name: string; timezone: string } | null;
  if (!m) return null;
  return {
    mosque: m,
    screens: (must('screens', screens) ?? []) as ScreenItem[],
    devices: (must('devices', devices) ?? []) as DeviceItem[],
    published: ((must('version', version) as { version: number } | null)?.version ?? 0),
  };
}
