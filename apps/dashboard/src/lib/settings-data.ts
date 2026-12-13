import 'server-only';
import { defaultSsid } from '@masjid/cloud';
import { ThemeSchema, type Theme } from '@masjid/core';
import { createClient } from '@/lib/supabase/server';
import type { StoredSettings } from './prayer-settings';
import type { MosqueForPrayer } from './prayer-times';

// What the Jadwal, Profil and Tampilan pages read, as the signed-in user (RLS). Explicit columns.

function must<T>(what: string, r: { data: T; error: { code?: string } | null }): T {
  if (r.error) throw new Error(`settings: ${what} failed (${r.error.code ?? 'unknown'})`);
  return r.data;
}

export type MosqueProfile = MosqueForPrayer & { lang_primary: 'id' | 'en'; lang_secondary: 'id' | 'en' | null; theme_id: string };

export async function loadMosque(mosqueId: string): Promise<MosqueProfile | null> {
  const sb = await createClient();
  const r = await sb
    .from('mosques')
    .select('id, name, place, lat, lng, timezone, lang_primary, lang_secondary, theme_id')
    .eq('id', mosqueId)
    .maybeSingle();
  return must('mosque', r) as MosqueProfile | null;
}

export async function loadStoredSettings(mosqueId: string): Promise<StoredSettings | null> {
  const sb = await createClient();
  const r = await sb.from('mosque_settings').select('prayer, iqamah, jumuah, quiet').eq('mosque_id', mosqueId).maybeSingle();
  return must('settings', r) as StoredSettings | null;
}

/**
 * What the Profil page shows of the mosque Wi-Fi (owners and platform admins; RLS refuses anyone
 * else): the saved name (`''` when none, so the default applies), that name's default for the
 * placeholder, and only whether a password is saved. The password itself is never read here.
 */
export type NetworkView = { ssid: string; defaultSsid: string; passwordSet: boolean };

export async function loadNetwork(mosqueId: string, mosqueName: string): Promise<NetworkView> {
  const sb = await createClient();
  const r = await sb.from('mosque_network').select('network').eq('mosque_id', mosqueId).maybeSingle();
  const n = must('network', r) as { network: { ssid?: unknown; password?: unknown } } | null;
  const ssid = typeof n?.network.ssid === 'string' ? n.network.ssid : '';
  return { ssid, defaultSsid: defaultSsid(mosqueName), passwordSet: typeof n?.network.password === 'string' && n.network.password !== '' };
}

/** The shipped themes that pass the schema, the part the cards need. */
export type ThemeCard = { id: string; name: string; display: string; body: string; sky: string[] };

export async function loadThemeCards(): Promise<ThemeCard[]> {
  const sb = await createClient();
  const r = await sb.from('themes').select('id, data').order('id');
  const rows = (must('themes', r) ?? []) as { id: string; data: unknown }[];
  return rows.flatMap((row) => {
    const p = ThemeSchema.safeParse(row.data);
    if (!p.success) return [];
    const th: Theme = p.data;
    return [{ id: row.id, name: th.name, display: th.fonts.display, body: th.fonts.body, sky: Object.values(th.sky).map((s) => s.gradient[1]) }];
  });
}
