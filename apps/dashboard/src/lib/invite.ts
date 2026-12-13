import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { headers } from 'next/headers';
import { serviceClient } from '@/lib/supabase/service';

// Inviting a person to a mosque (Anggota page, and the owner of a new mosque on Admin Platform).
// The caller has already checked the user's rights; the membership row is then written through
// the user's own RLS client, so the database checks them again.

export type MemberRoleChoice = 'owner' | 'editor';
export const isRoleChoice = (v: unknown): v is MemberRoleChoice => v === 'owner' || v === 'editor';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
/** A trimmed, lower-cased email address, or null when it does not look like one. */
export function normalEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

/**
 * The dashboard's public origin for links in emails: SITE_URL. Production requires it (a Host
 * header must never decide where an email link points); in development the request's own host
 * is used when it is unset. Supabase Auth only follows redirects on its allow list
 * (supabase/config.toml additional_redirect_urls; the project settings in production).
 */
export async function siteOrigin(): Promise<string> {
  const fixed = process.env.SITE_URL?.trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  if (process.env.NODE_ENV === 'production') throw new Error('SITE_URL must be set in production (links in emails)');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${proto}://${host}`;
}

type AuthUser = { id: string; email_confirmed_at?: string | null; last_sign_in_at?: string | null };

/** The existing auth user with this email (service role), or null. */
async function findUser(email: string): Promise<AuthUser | null> {
  const admin = serviceClient().auth.admin;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers failed (${error.status ?? 'unknown'})`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
  return null;
}

/**
 * An account someone has actually taken up: its email was confirmed or it has signed in. Only
 * such an account is added without an email. An account that exists but was never confirmed or
 * used (an invitation not yet opened, or one made through a sign-up form) gets an invitation, so
 * the person who owns the address must follow a link sent to it.
 */
const isActive = (u: AuthUser) => !!(u.email_confirmed_at || u.last_sign_in_at);

const isEmailExists = (e: { code?: string; status?: number } | null) => !!e && (e.code === 'email_exists' || e.status === 422);

/**
 * Sends a fresh link to an existing account that has never signed in: a new invitation while it
 * is unconfirmed (Supabase re-sends invites to unconfirmed users), else a password-recovery
 * email, whose link also leads to /akun/sandi to set a password. True when one was sent.
 */
async function sendFreshLink(email: string, origin: string): Promise<boolean> {
  const auth = serviceClient().auth;
  const inv = await auth.admin.inviteUserByEmail(email, { redirectTo: `${origin}/auth/callback` });
  if (!inv.error) return true;
  if (!isEmailExists(inv.error)) {
    console.error(`invite: new link not sent (${inv.error.code ?? inv.error.status ?? 'unknown'})`);
    return false;
  }
  const rec = await auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/callback?next=/akun/sandi` });
  if (rec.error) console.error(`invite: recovery link not sent (${rec.error.code ?? rec.error.status ?? 'unknown'})`);
  return !rec.error;
}

export type InviteOutcome =
  | { ok: true; invited: boolean; /** An existing member who never signed in got a new link. */ resent?: true }
  | { ok: false; reason: 'already_member' | 'failed' };

/**
 * Adds `email` to the mosque with `role`. An address without an account, or whose account was
 * never confirmed or used, is invited (Supabase sends the email, whose link signs in through
 * /auth/callback and goes on to /akun/sandi to set a password); an account in use is added
 * directly. A member who already signed in is reported as such before anything is sent; a member
 * who never signed in (an invitation expired or lost) gets a fresh link instead. The membership
 * row is written through `rls`, the signed-in user's client, so the database checks the caller's
 * rights again.
 *
 * Supabase Auth cannot send a plain "you were added" email to an existing account; that needs
 * the platform's own mail sender (Plan 5).
 */
export async function inviteOrAdd(rls: SupabaseClient, mosqueId: string, email: string, role: MemberRoleChoice): Promise<InviteOutcome> {
  let origin: string;
  try {
    origin = await siteOrigin();
  } catch (e) {
    console.error(`invite: ${e instanceof Error ? e.message : 'no site origin'}`);
    return { ok: false, reason: 'failed' };
  }
  const redirectTo = `${origin}/auth/callback`;
  const existing = await findUser(email);
  let userId = existing?.id ?? null;
  let invited = false;
  if (existing) {
    const m = await rls.from('mosque_members').select('user_id').eq('mosque_id', mosqueId).eq('user_id', existing.id).maybeSingle();
    if (m.error) return { ok: false, reason: 'failed' };
    if (m.data) {
      if (existing.last_sign_in_at) return { ok: false, reason: 'already_member' };
      // Invited before but never signed in (the link expired or got lost): send a new one.
      return (await sendFreshLink(email, origin)) ? { ok: true, invited: true, resent: true } : { ok: false, reason: 'failed' };
    }
  }
  if (!existing || !isActive(existing)) {
    const inv = await serviceClient().auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!inv.error && inv.data.user) {
      userId = inv.data.user.id;
      invited = true;
    } else if (isEmailExists(inv.error)) {
      // Created or confirmed between the lookup and the invite: an account in use.
      userId = (await findUser(email))?.id ?? null;
    } else {
      userId = null;
    }
    if (!userId) {
      console.error(`invite failed (${inv.error?.code ?? inv.error?.status ?? 'no user'})`);
      return { ok: false, reason: 'failed' };
    }
  }
  const w = await rls.from('mosque_members').insert({ mosque_id: mosqueId, user_id: userId, role }).select('user_id');
  if (w.error) return { ok: false, reason: w.error.code === '23505' ? 'already_member' : 'failed' };
  if (!w.data || w.data.length === 0) return { ok: false, reason: 'failed' };
  return { ok: true, invited };
}
