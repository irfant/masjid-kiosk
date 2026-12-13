import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { serviceClient } from '@/lib/supabase/service';

export type MemberItem = { userId: string; email: string; role: 'owner' | 'editor'; since: string };

/**
 * The mosque's members, read as the signed-in user (RLS), with their email addresses from the
 * auth server (service role). Only call it after checking the caller may manage members
 * (canManage): it reveals other people's email addresses.
 */
export async function loadMembers(mosqueId: string): Promise<MemberItem[]> {
  const sb = await createClient();
  const r = await sb.from('mosque_members').select('user_id, role, created_at').eq('mosque_id', mosqueId).order('created_at');
  if (r.error) throw new Error(`members: list failed (${r.error.code ?? 'unknown'})`);
  const rows = (r.data ?? []) as { user_id: string; role: 'owner' | 'editor'; created_at: string }[];
  const admin = serviceClient().auth.admin;
  const emails = await Promise.all(rows.map(async (m) => (await admin.getUserById(m.user_id)).data.user?.email ?? ''));
  return rows
    .map((m, i) => ({ userId: m.user_id, email: emails[i] ?? '', role: m.role, since: m.created_at }))
    .sort((a, b) => (a.role === b.role ? a.email.localeCompare(b.email) : a.role === 'owner' ? -1 : 1));
}
