'use server';

import { revalidatePath } from 'next/cache';
import { canManage, requireMember } from '@/lib/access';
import { inviteOrAdd, isRoleChoice, normalEmail } from '@/lib/invite';
import { lt, refusal, type ActionResult } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';

// Server actions of the Anggota page: owner-level only (owners and platform admins), checked
// here on the server. Rows are written through the user's own RLS client; the database keeps at
// least one owner per mosque (trigger keep_last_owner, SQLSTATE 23514, ruling P2-R3).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const NOT_ALLOWED = refusal('Hanya pengurus utama yang dapat mengelola anggota.', 'Only the main committee member can manage members.');
const NOT_SAVED = refusal('Perubahan belum tersimpan. Coba lagi sebentar lagi.', 'The changes were not saved. Please try again shortly.');
const LAST_OWNER = refusal('Masjid harus punya minimal satu pengurus utama.', 'A mosque must have at least one main committee member.');
const GONE = refusal('Anggota ini sudah tidak ada. Muat ulang halaman.', 'This member no longer exists. Reload the page.');
const BAD_EMAIL = refusal('Tulis alamat email yang benar, misalnya nama@contoh.id.', 'Enter a valid email address, for example name@example.org.');
const BAD_ROLE = refusal('Pilih peran: pengurus utama atau editor.', 'Choose a role: main committee member or editor.');

async function manager(input: unknown): Promise<{ mosqueId: string } | { refused: ActionResult & { ok: false } }> {
  const mosqueId = isObj(input) && typeof input.mosqueId === 'string' && UUID.test(input.mosqueId) ? input.mosqueId : null;
  if (!mosqueId) return { refused: NOT_SAVED };
  const { role } = await requireMember(mosqueId);
  if (!canManage(role)) return { refused: NOT_ALLOWED };
  return { mosqueId };
}

const done = (mosqueId: string, id: string, en: string): ActionResult => {
  revalidatePath(`/m/${mosqueId}/anggota`);
  return { ok: true, message: lt(id, en) };
};

/** Invites an email with a role; an address that already has an account is added directly. */
export async function inviteMember(input: unknown): Promise<ActionResult> {
  const m = await manager(input);
  if ('refused' in m) return m.refused;
  const email = normalEmail(isObj(input) ? input.email : undefined);
  if (!email) return BAD_EMAIL;
  const role = isObj(input) ? input.role : undefined;
  if (!isRoleChoice(role)) return BAD_ROLE;

  const r = await inviteOrAdd(await createClient(), m.mosqueId, email, role);
  if (!r.ok) {
    return r.reason === 'already_member'
      ? refusal(`${email} sudah menjadi anggota masjid ini.`, `${email} is already a member of this mosque.`)
      : refusal('Undangan belum terkirim. Coba lagi sebentar lagi.', 'The invitation was not sent. Please try again shortly.');
  }
  if (r.resent) {
    return done(
      m.mosqueId,
      `${email} sudah diundang tetapi belum pernah masuk. Tautan baru dikirim ke email itu.`,
      `${email} was invited but has never signed in. A new link was sent to that address.`,
    );
  }
  // One message either way, so the form does not tell which addresses already have an account.
  return done(
    m.mosqueId,
    `${email} ditambahkan. Jika belum punya akun, undangan dikirim ke email itu.`,
    `${email} was added. If they have no account yet, an invitation was sent to that address.`,
  );
}

/** Owner ↔ editor. Demoting the last owner is refused by the database. */
export async function changeMemberRole(input: unknown): Promise<ActionResult> {
  const m = await manager(input);
  if ('refused' in m) return m.refused;
  const userId = isObj(input) && typeof input.userId === 'string' && UUID.test(input.userId) ? input.userId : null;
  if (!userId) return GONE;
  const role = isObj(input) ? input.role : undefined;
  if (!isRoleChoice(role)) return BAD_ROLE;
  const sb = await createClient();
  const w = await sb.from('mosque_members').update({ role }).eq('mosque_id', m.mosqueId).eq('user_id', userId).select('user_id');
  if (w.error) return w.error.code === '23514' ? LAST_OWNER : NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  return done(m.mosqueId, 'Peran anggota diubah.', "The member's role was changed.");
}

/** Removes a member from this mosque (their account stays). Removing the last owner is refused. */
export async function removeMember(input: unknown): Promise<ActionResult> {
  const m = await manager(input);
  if ('refused' in m) return m.refused;
  const userId = isObj(input) && typeof input.userId === 'string' && UUID.test(input.userId) ? input.userId : null;
  if (!userId) return GONE;
  const sb = await createClient();
  const w = await sb.from('mosque_members').delete().eq('mosque_id', m.mosqueId).eq('user_id', userId).select('user_id');
  if (w.error) return w.error.code === '23514' ? LAST_OWNER : NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  return done(m.mosqueId, 'Anggota dikeluarkan dari masjid ini.', 'The member was removed from this mosque.');
}
