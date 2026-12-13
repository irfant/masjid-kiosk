'use server';

import { checkThemeContrast, ThemeSchema } from '@masjid/core';
import { revalidatePath } from 'next/cache';
import { lm } from '@/i18n/local';
import { canManage, requireMember } from '@/lib/access';
import { parseNetworkDraft, type NetworkValue } from '@/lib/network-settings';
import { validateProfileDraft } from '@/lib/profile-settings';
import { mergeSettings, validatePrayerDraft } from '@/lib/prayer-settings';
import { publishAfterSave } from '@/lib/publish';
import { lt, type ActionResult, type Issue, type SaveResult } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';

// Server actions of the Jadwal, Profil and Tampilan pages. Each one: validates the (untrusted)
// input, checks the caller's role, writes through the caller's own RLS client, and only then
// publishes to the screens with the service client. Nothing is published unless the write stuck.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const refuse = (issues: Issue[]): SaveResult => ({ ok: false, saved: false, issues });
const NOT_SAVED = refuse([
  { path: '', message: lt('Perubahan belum tersimpan. Coba lagi sebentar lagi.', 'The changes were not saved. Please try again shortly.') },
]);
const NOT_ALLOWED = refuse([
  { path: '', message: lt('Hanya pengurus utama yang dapat mengubah bagian ini.', 'Only the main committee member can change this section.') },
]);

/** The mosque id from the action input, or null when it is not a UUID. */
const mosqueIdOf = (input: unknown): string | null => {
  const id = isObj(input) ? input.mosqueId : undefined;
  return typeof id === 'string' && UUID.test(id) ? id : null;
};

async function publish(mosqueId: string, userId: string, paths: string[]): Promise<SaveResult> {
  for (const p of paths) revalidatePath(`/m/${mosqueId}${p}`);
  const r = await publishAfterSave(mosqueId, userId);
  return r.ok ? r : { ok: false, saved: true, issues: r.issues };
}

/** Prayer adjustments, iqamah, Jumu'ah, quiet times and Hijri correction. Any member (editors too). */
export async function savePrayerSettings(input: unknown): Promise<SaveResult> {
  const mosqueId = mosqueIdOf(input);
  if (!mosqueId) return NOT_SAVED;
  const { user } = await requireMember(mosqueId);

  const v = validatePrayerDraft(isObj(input) ? input.draft : undefined);
  if (!v.ok) return refuse(v.issues);

  const sb = await createClient();
  const stored = await sb.from('mosque_settings').select('prayer, quiet').eq('mosque_id', mosqueId).maybeSingle();
  if (stored.error || !stored.data) return NOT_SAVED;
  const merged = mergeSettings(stored.data as { prayer: unknown; quiet: unknown }, v.value);
  if (!merged.ok) return refuse(merged.issues);

  const w = await sb.from('mosque_settings').update(merged.row).eq('mosque_id', mosqueId).select('mosque_id');
  if (w.error || !w.data || w.data.length === 0) return NOT_SAVED;
  return publish(mosqueId, user.id, ['', '/jadwal']);
}

/** Name, place, coordinates, time zone and languages. Owners and platform admins only. */
export async function saveProfile(input: unknown): Promise<SaveResult> {
  const mosqueId = mosqueIdOf(input);
  if (!mosqueId) return NOT_SAVED;
  const { user, role } = await requireMember(mosqueId);
  if (!canManage(role)) return NOT_ALLOWED;

  const v = validateProfileDraft(isObj(input) ? input.profile : undefined);
  if (!v.ok) return refuse(v.issues);

  const sb = await createClient();
  const w = await sb.from('mosques').update(v.row).eq('id', mosqueId).select('id');
  if (w.error || !w.data || w.data.length === 0) return NOT_SAVED;
  return publish(mosqueId, user.id, ['', '/profil', '/jadwal']);
}

/** Picks one of the shipped themes. Owners and platform admins only; the theme must pass the contrast check. */
export async function chooseTheme(input: unknown): Promise<SaveResult> {
  const mosqueId = mosqueIdOf(input);
  const themeId = isObj(input) && typeof input.themeId === 'string' ? input.themeId : '';
  if (!mosqueId) return NOT_SAVED;
  const { user, role } = await requireMember(mosqueId);
  if (!canManage(role)) return NOT_ALLOWED;

  const sb = await createClient();
  const theme = themeId ? await sb.from('themes').select('id, data').eq('id', themeId).maybeSingle() : null;
  if (!theme || theme.error || !theme.data) {
    return refuse([{ path: 'theme', message: lt('Tema ini tidak ditemukan.', 'This theme was not found.') }]);
  }
  const parsed = ThemeSchema.safeParse((theme.data as { data: unknown }).data);
  if (!parsed.success || !checkThemeContrast(parsed.data).ok) {
    return refuse([
      {
        path: 'theme',
        message: lt(
          'Tema ini tidak bisa dipakai karena tulisannya kurang terbaca di layar. Pilih tema lain.',
          'This theme cannot be used because its text is hard to read on the screen. Choose another theme.',
        ),
      },
    ]);
  }

  const w = await sb.from('mosques').update({ theme_id: themeId }).eq('id', mosqueId).select('id');
  if (w.error || !w.data || w.data.length === 0) return NOT_SAVED;
  return publish(mosqueId, user.id, ['', '/tampilan']);
}

/**
 * The mosque Wi-Fi: its name and password (`mosque_network`, owner-only). Owners and platform
 * admins only. `input` is `{ ssid, password? }` (see `parseNetworkDraft`): no `password` keeps the
 * saved one. Saved through the caller's own RLS client; nothing is published, because the hub
 * receives the settings from the device API (with its next heartbeat), never in the snapshot.
 * The answer never contains the password.
 */
export async function saveNetwork(mosqueId: string, input: unknown): Promise<ActionResult> {
  const fail = (key: 'profil.wifi.notAllowed' | 'save.error'): ActionResult => ({ ok: false, issues: [{ path: '', message: lm(key) }] });
  if (typeof mosqueId !== 'string' || !UUID.test(mosqueId)) return fail('save.error');
  const { role } = await requireMember(mosqueId);
  if (!canManage(role)) return fail('profil.wifi.notAllowed');

  const v = parseNetworkDraft(input);
  if (!v.ok) return { ok: false, issues: v.issues };

  const sb = await createClient();
  let password = v.password;
  if (password === undefined) {
    const stored = await sb.from('mosque_network').select('network').eq('mosque_id', mosqueId).maybeSingle();
    if (stored.error) return fail('save.error');
    const old = (stored.data as { network?: NetworkValue } | null)?.network?.password;
    password = typeof old === 'string' && old !== '' ? old : null;
  }
  const network: NetworkValue = { ...(v.ssid !== '' ? { ssid: v.ssid } : {}), ...(password ? { password } : {}) };

  const w = await sb.from('mosque_network').upsert({ mosque_id: mosqueId, network }, { onConflict: 'mosque_id' }).select('mosque_id');
  if (w.error || !w.data || w.data.length === 0) return fail('save.error');
  revalidatePath(`/m/${mosqueId}/profil`);
  return { ok: true, message: lm('profil.wifi.ok') };
}
