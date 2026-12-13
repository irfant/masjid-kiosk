import 'server-only';
import type { User } from '@supabase/supabase-js';
import { forbidden, notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { readAllPages } from '@/lib/paging';
import { createClient } from '@/lib/supabase/server';

/** 'admin' = a platform admin without a membership row (spec 7.6: admins may do everything). */
export type MemberRole = 'owner' | 'editor' | 'admin';
/** Owner-level rights in the UI (profile, theme, screens, members). */
export const canManage = (role: MemberRole) => role === 'owner' || role === 'admin';
export type Membership = { mosqueId: string; name: string; role: MemberRole };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UNSAFE = /[\u0000-\u001f\u007f\\]/;
const BASE = 'http://x.invalid';

/**
 * A same-site path to return to after signing in, or `fallback`. Browsers strip tabs and newlines
 * from URLs and read `\` as `/`, so `/\t/evil.com` or `/\evil.com` would leave the site: any
 * control character or backslash (raw or percent-encoded) is refused, and the result must resolve
 * to our own origin. Returns only path, query and fragment.
 */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || UNSAFE.test(next)) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  if (UNSAFE.test(decoded) || decoded.startsWith('//')) return fallback;
  let u: URL;
  try {
    u = new URL(next, BASE);
  } catch {
    return fallback;
  }
  if (u.origin !== BASE || u.pathname.startsWith('//')) return fallback;
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The signed-in user (validated with the auth server), or a redirect to /login. */
export const requireUser = cache(async (nextPath?: string): Promise<User> => {
  const sb = await createClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect(nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login');
  return data.user;
});

/**
 * The user's role in a mosque. Signed out → /login; not a member → 403 (src/app/forbidden.tsx).
 * Membership is read through the user's own RLS client, so the database decides what they can
 * see: a row of another mosque never comes back, whatever this code asks for. A platform admin
 * without a membership row gets role 'admin' (RLS lets admins read and change every mosque).
 */
export const requireMember = cache(async (mosqueId: string): Promise<{ user: User; role: MemberRole }> => {
  const user = await requireUser(`/m/${mosqueId}`);
  if (!UUID.test(mosqueId)) forbidden();
  const sb = await createClient();
  const { data, error } = await sb
    .from('mosque_members')
    .select('role')
    .eq('mosque_id', mosqueId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw new Error(`requireMember: membership lookup failed (${error.code ?? 'unknown'})`);
  if (data) return { user, role: (data as { role: MemberRole }).role };
  if (await isPlatformAdmin()) return { user, role: 'admin' };
  forbidden();
});

/** The mosques the user belongs to, by name. */
export const listMemberships = cache(async (userId: string): Promise<Membership[]> => {
  const sb = await createClient();
  const { data, error } = await sb.from('mosque_members').select('role, mosque:mosques(id, name)').eq('user_id', userId);
  if (error) throw new Error(`listMemberships failed (${error.code ?? 'unknown'})`);
  const rows = (data ?? []) as unknown as { role: MemberRole; mosque: { id: string; name: string } | null }[];
  return rows
    .flatMap((r) => (r.mosque ? [{ mosqueId: r.mosque.id, name: r.mosque.name, role: r.role }] : []))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
});

/** Every mosque the user can open: their memberships, plus all mosques (role 'admin') for platform admins. */
export const listAccessibleMosques = cache(async (userId: string, admin: boolean): Promise<Membership[]> => {
  const own = await listMemberships(userId);
  if (!admin) return own;
  const sb = await createClient();
  // Page by page: a single read stops at 1,000 rows, and the navigation must know every mosque
  // an admin can open (the home picker shows only the first PICKER_LIMIT).
  const all = await readAllPages<{ id: string; name: string }>('listAccessibleMosques', (from, to) =>
    sb.from('mosques').select('id, name').order('name').order('id').range(from, to),
  );
  const mine = new Set(own.map((m) => m.mosqueId));
  const others = all
    .filter((m) => !mine.has(m.id))
    .map((m) => ({ mosqueId: m.id, name: m.name, role: 'admin' as const }));
  return [...own, ...others].sort((a, b) => a.name.localeCompare(b.name, 'id'));
});

export const isPlatformAdmin = cache(async (): Promise<boolean> => {
  const sb = await createClient();
  const { data, error } = await sb.rpc('is_platform_admin');
  return !error && data === true;
});

/**
 * Admin Platform's gate: signed out → /login; signed in but not a platform admin → 404 (the
 * section does not exist for them). Every admin page and loader calls it, not only the layout.
 */
export const requirePlatformAdmin = cache(async (): Promise<User> => {
  const user = await requireUser('/admin');
  if (!(await isPlatformAdmin())) notFound();
  return user;
});
