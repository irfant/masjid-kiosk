'use server';

import { revalidatePath } from 'next/cache';
import { isPlatformAdmin, requireUser } from '@/lib/access';
import { parseDraft } from '@/lib/content/schema';
import { inviteOrAdd, normalEmail } from '@/lib/invite';
import { validateProfileDraft } from '@/lib/profile-settings';
import { publishAfterSave } from '@/lib/publish';
import { republishAll } from '@/lib/republish';
import { lt, refusal, type ActionResult, type AdminSaveResult, type Issue } from '@/lib/save-result';
import { createClient } from '@/lib/supabase/server';
import { NEWS_TZ, parseNewsDraft } from './news';

// Server actions of Admin Platform. Every one first checks that the caller is a platform admin
// (the database's RLS checks again: only admins may insert mosques or write platform quotes and
// news). A quote or news save then republishes every mosque, one by one, and reports failures
// per mosque: the next snapshot of each mosque carries the change.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const NOT_ALLOWED = refusal('Hanya admin platform yang dapat melakukan ini.', 'Only platform admins can do this.');
const NOT_SAVED = refusal('Perubahan belum tersimpan. Coba lagi sebentar lagi.', 'The changes were not saved. Please try again shortly.');
const GONE = refusal('Item ini sudah tidak ada. Muat ulang halaman.', 'This item no longer exists. Reload the page.');

/** The admin's user id, or null when the caller is not a platform admin. */
async function adminId(): Promise<string | null> {
  const user = await requireUser('/admin');
  return (await isPlatformAdmin()) ? user.id : null;
}

async function republished(userId: string, path: string): Promise<AdminSaveResult> {
  revalidatePath(path);
  const results = await republishAll(userId);
  return {
    ok: true,
    published: results.filter((r) => r.ok).length,
    failures: results.flatMap((r) => (r.ok ? [] : [{ name: r.name, issues: r.issues }])),
  };
}

// --------------------------------------------------------------------------------- mosques

/** Creates a mosque (with a `main` screen), invites its owner and publishes its first version. */
export async function createMosque(input: unknown): Promise<ActionResult & { mosqueId?: string }> {
  const userId = await adminId();
  if (!userId) return NOT_ALLOWED;
  const d = isObj(input) ? input : {};
  const v = validateProfileDraft({ name: d.name, place: d.place, lat: d.lat, lng: d.lng, timezone: d.timezone, langPrimary: 'id', langSecondary: 'en' });
  const email = normalEmail(d.ownerEmail);
  const issues: Issue[] = v.ok ? [] : [...v.issues];
  if (!email) issues.push({ path: 'owner', message: lt('Tulis email pengurus utama yang benar.', "Enter the main committee member's email correctly.") });
  if (!v.ok || !email) return { ok: false, issues };

  const sb = await createClient();
  const m = await sb.from('mosques').insert(v.row).select('id').single();
  if (m.error || !m.data) return NOT_SAVED;
  const mosqueId = (m.data as { id: string }).id;
  const screen = await sb.from('screens').insert({ mosque_id: mosqueId, key: 'main', name_id: 'Ruang utama', name_en: 'Main hall' }).select('id');
  if (screen.error || !screen.data || screen.data.length === 0) {
    // A mosque without its screen is not usable: undo, so the admin can simply try again.
    await sb.from('mosques').delete().eq('id', mosqueId);
    return NOT_SAVED;
  }

  const inv = await inviteOrAdd(sb, mosqueId, email, 'owner');
  const pub = await publishAfterSave(mosqueId, userId);
  revalidatePath('/admin/masjid');
  revalidatePath('/');
  if (!inv.ok) {
    return {
      ok: false,
      mosqueId,
      issues: [{ path: 'owner', message: lt(`Masjid dibuat, tetapi undangan ke ${email} belum terkirim. Undang lagi dari halaman Anggota masjid itu.`, `The mosque was created, but the invitation to ${email} was not sent. Invite them again from that mosque's Members page.`) }],
    };
  }
  const sent = `${email} menjadi pengurus utamanya. Jika belum punya akun, undangan dikirim ke email itu.`;
  const sentEn = `${email} is its main committee member. If they have no account yet, an invitation was sent to that address.`;
  const pubId = pub.ok ? '' : ' Kiriman pertama ke layar belum berhasil; simpan pengaturan masjid itu sekali lagi.';
  const pubEn = pub.ok ? '' : ' The first publish to the screens failed; save that mosque\'s settings once more.';
  return { ok: true, mosqueId, message: lt(`Masjid dibuat. ${sent}${pubId}`, `Mosque created. ${sentEn}${pubEn}`) };
}

// ------------------------------------------------------------------------- platform quotes

const quoteCtx = { tz: NEWS_TZ, screenKeys: [] as string[] };

/** Adds (no id) or changes a platform quote, then republishes every mosque. */
export async function savePlatformQuote(input: unknown): Promise<AdminSaveResult> {
  const userId = await adminId();
  if (!userId) return NOT_ALLOWED;
  const id = isObj(input) ? input.id : undefined;
  if (id !== undefined && (typeof id !== 'string' || !UUID.test(id))) return NOT_SAVED;
  const v = parseDraft('quotes', isObj(input) ? input.draft : undefined, quoteCtx);
  if (!v.ok) return { ok: false, issues: v.issues };
  const sb = await createClient();
  const w =
    id === undefined
      ? await sb.from('quotes').insert({ ...v.row, mosque_id: null }).select('id')
      : await sb.from('quotes').update(v.row).eq('id', id).is('mosque_id', null).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return id === undefined ? NOT_SAVED : GONE;
  return republished(userId, '/admin/kutipan');
}

export async function deletePlatformQuote(input: unknown): Promise<AdminSaveResult> {
  const userId = await adminId();
  if (!userId) return NOT_ALLOWED;
  const id = isObj(input) && typeof input.id === 'string' && UUID.test(input.id) ? input.id : null;
  if (!id) return NOT_SAVED;
  const sb = await createClient();
  const w = await sb.from('quotes').delete().eq('id', id).is('mosque_id', null).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  return republished(userId, '/admin/kutipan');
}

// ------------------------------------------------------------------------------------ news

export async function saveNews(input: unknown): Promise<AdminSaveResult> {
  const userId = await adminId();
  if (!userId) return NOT_ALLOWED;
  const id = isObj(input) ? input.id : undefined;
  if (id !== undefined && (typeof id !== 'string' || !UUID.test(id))) return NOT_SAVED;
  const v = parseNewsDraft(isObj(input) ? input.draft : undefined);
  if (!v.ok) return v;
  const sb = await createClient();
  const w = id === undefined ? await sb.from('news').insert(v.row).select('id') : await sb.from('news').update(v.row).eq('id', id).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return id === undefined ? NOT_SAVED : GONE;
  return republished(userId, '/admin/berita');
}

export async function deleteNews(input: unknown): Promise<AdminSaveResult> {
  const userId = await adminId();
  if (!userId) return NOT_ALLOWED;
  const id = isObj(input) && typeof input.id === 'string' && UUID.test(input.id) ? input.id : null;
  if (!id) return NOT_SAVED;
  const sb = await createClient();
  const w = await sb.from('news').delete().eq('id', id).select('id');
  if (w.error) return NOT_SAVED;
  if (!w.data || w.data.length === 0) return GONE;
  return republished(userId, '/admin/berita');
}
