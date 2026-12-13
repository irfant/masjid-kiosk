'use server';

import { claimPairing, revokeDevice as revokeDeviceApi } from '@masjid/cloud';
import { revalidatePath } from 'next/cache';
import { canManage, requireMember } from '@/lib/access';
import { getCloudDeps } from '@/lib/cloud';
import { publishAfterSave } from '@/lib/publish';
import { lt, refusal, type ActionResult, type Issue, type SaveResult } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';
import { screenKeyFromName } from './keys';

// Server actions of the Layar page. Every one is owner-level (owners and platform admins,
// canManage) and checks that here, on the server: editors see the page read-only. Screens are
// written through the user's own RLS client; pairing and revoking go through packages/cloud with
// the service role, only after that check.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const MAX_NAME = 60;

const NOT_ALLOWED = refusal(
  'Hanya pengurus utama yang dapat mengelola layar dan perangkat.',
  'Only the main committee member can manage screens and devices.',
);
const NOT_SAVED = refusal('Perubahan belum tersimpan. Coba lagi sebentar lagi.', 'The changes were not saved. Please try again shortly.');
const notSaved = (r: { issues: Issue[] }): SaveResult => ({ ok: false, saved: false, issues: r.issues });

/** The mosque id of the input when the caller may manage its screens; otherwise the refusal. */
async function manager(input: unknown): Promise<{ mosqueId: string; userId: string } | { refused: ActionResult & { ok: false } }> {
  const mosqueId = isObj(input) && typeof input.mosqueId === 'string' && UUID.test(input.mosqueId) ? input.mosqueId : null;
  if (!mosqueId) return { refused: NOT_SAVED };
  const { user, role } = await requireMember(mosqueId);
  if (!canManage(role)) return { refused: NOT_ALLOWED };
  return { mosqueId, userId: user.id };
}

function names(input: unknown): { nameId: string; nameEn: string } | null {
  const nameId = str(isObj(input) ? input.nameId : '');
  const nameEn = str(isObj(input) ? input.nameEn : '');
  if (nameId === '' || nameId.length > MAX_NAME || nameEn.length > MAX_NAME) return null;
  return { nameId, nameEn };
}
const BAD_NAME = refusal(`Nama layar wajib diisi, paling banyak ${MAX_NAME} huruf.`, `The screen name is required, at most ${MAX_NAME} characters.`);

async function republish(mosqueId: string, userId: string): Promise<SaveResult> {
  revalidatePath(`/m/${mosqueId}`);
  revalidatePath(`/m/${mosqueId}/layar`);
  const r = await publishAfterSave(mosqueId, userId);
  return r.ok ? r : { ok: false, saved: true, issues: r.issues };
}

/** Adds a screen (its key comes from the name), then publishes: the snapshot lists the screens. */
export async function addScreen(input: unknown): Promise<SaveResult> {
  const m = await manager(input);
  if ('refused' in m) return notSaved(m.refused);
  const n = names(input);
  if (!n) return notSaved(BAD_NAME);
  const sb = await createClient();
  const existing = await sb.from('screens').select('key').eq('mosque_id', m.mosqueId);
  if (existing.error) return notSaved(NOT_SAVED);
  const key = screenKeyFromName(n.nameId, ((existing.data ?? []) as { key: string }[]).map((s) => s.key));
  const w = await sb.from('screens').insert({ mosque_id: m.mosqueId, key, name_id: n.nameId, name_en: n.nameEn }).select('id');
  if (w.error || !w.data || w.data.length === 0) return notSaved(NOT_SAVED);
  return republish(m.mosqueId, m.userId);
}

/** Renames a screen of this mosque. The key stays, so TVs and announcements keep pointing at it. */
export async function renameScreen(input: unknown): Promise<SaveResult> {
  const m = await manager(input);
  if ('refused' in m) return notSaved(m.refused);
  const screenId = isObj(input) && typeof input.screenId === 'string' && UUID.test(input.screenId) ? input.screenId : null;
  if (!screenId) return notSaved(NOT_SAVED);
  const n = names(input);
  if (!n) return notSaved(BAD_NAME);
  const sb = await createClient();
  const w = await sb.from('screens').update({ name_id: n.nameId, name_en: n.nameEn }).eq('id', screenId).eq('mosque_id', m.mosqueId).select('id');
  if (w.error || !w.data || w.data.length === 0) return notSaved(NOT_SAVED);
  return republish(m.mosqueId, m.userId);
}

const CLAIM_ERRORS: Record<number, ActionResult & { ok: false }> = {
  400: refusal(
    'Kode harus 6 huruf atau angka seperti yang tampil di layar TV.',
    'The code must be the 6 letters or digits shown on the TV.',
  ),
  404: refusal(
    'Kode tidak ditemukan. Periksa lagi kode yang tampil di layar TV.',
    'Code not found. Check the code shown on the TV again.',
  ),
  409: refusal(
    'Kode ini sudah dipakai. Jika TV masih menampilkan kode, tunggu kode baru lalu masukkan lagi.',
    'This code has already been used. If the TV still shows a code, wait for a new one and enter it again.',
  ),
  410: refusal(
    'Kode sudah kedaluwarsa (berlaku 15 menit). Layar TV akan menampilkan kode baru.',
    'The code has expired (codes last 15 minutes). The TV will show a new code.',
  ),
  429: refusal(
    'Terlalu banyak percobaan kode yang salah. Tunggu 15 menit lalu coba lagi.',
    'Too many wrong codes were tried. Wait 15 minutes and try again.',
  ),
};

/** Pairs the hub showing `code` with this mosque and screen. */
export async function claimDevice(input: unknown): Promise<ActionResult> {
  const m = await manager(input);
  if ('refused' in m) return m.refused;
  const code = isObj(input) && typeof input.code === 'string' ? input.code : '';
  const screenKey = isObj(input) && typeof input.screenKey === 'string' ? input.screenKey : '';
  if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(code.toUpperCase().replace(/[\s-]/g, ''))) return CLAIM_ERRORS[400]!;
  const sb = await createClient();
  const screen = screenKey ? await sb.from('screens').select('id').eq('mosque_id', m.mosqueId).eq('key', screenKey).maybeSingle() : null;
  if (!screen || screen.error || !screen.data) {
    return refusal('Layar yang dipilih tidak ditemukan. Muat ulang halaman lalu pilih lagi.', 'The chosen screen was not found. Reload the page and choose again.');
  }
  const deps = getCloudDeps();
  const r = await claimPairing(deps, { code, mosqueId: m.mosqueId, screenKey, actorUserId: m.userId });
  if (r.status !== 200) return CLAIM_ERRORS[r.status] ?? NOT_SAVED;
  // A hub has nothing to show until the mosque has published once.
  if (((await deps.db.publishedState(m.mosqueId))?.version ?? 0) < 1) await publishAfterSave(m.mosqueId, m.userId);
  revalidatePath(`/m/${m.mosqueId}`);
  revalidatePath(`/m/${m.mosqueId}/layar`);
  return {
    ok: true,
    message: lt(
      'Perangkat terpasang. Dalam beberapa menit layar TV menampilkan konten masjid.',
      'Device paired. Within a few minutes the TV shows the mosque content.',
    ),
  };
}

/** Revokes a device of this mosque: it stops receiving updates and keeps showing its last content. */
export async function revokeDevice(input: unknown): Promise<ActionResult> {
  const m = await manager(input);
  if ('refused' in m) return m.refused;
  const deviceId = isObj(input) && typeof input.deviceId === 'string' ? input.deviceId : '';
  const r = await revokeDeviceApi(getCloudDeps(), { deviceId, mosqueId: m.mosqueId });
  if (r.status !== 200) {
    return refusal('Perangkat ini sudah tidak ada. Muat ulang halaman.', 'This device no longer exists. Reload the page.');
  }
  revalidatePath(`/m/${m.mosqueId}`);
  revalidatePath(`/m/${m.mosqueId}/layar`);
  return {
    ok: true,
    message: lt(
      'Akses perangkat dicabut. Layar itu tidak lagi menerima pembaruan.',
      'Device access revoked. That screen no longer receives updates.',
    ),
  };
}
