'use server';

import { headers } from 'next/headers';
import { requireUser } from '@/lib/access';
import { siteOrigin } from '@/lib/invite';
import { clientIp } from '@/lib/rate-limit';
import { resetLimits } from './limits';
import { createClient } from '@/lib/supabase/server';
import { checkPassword, type PasswordProblem } from './password';

export type PasswordState = { ok?: true; error?: PasswordProblem | 'same' | 'failed' };

/** Sets or changes the signed-in user's password (also right after an invitation or a reset link). */
export async function setPassword(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  await requireUser('/akun/sandi');
  const password = String(form.get('password') ?? '');
  const problem = checkPassword(password, String(form.get('confirm') ?? ''));
  if (problem) return { error: problem };
  const sb = await createClient();
  const { error } = await sb.auth.updateUser({ password });
  if (error) return { error: error.code === 'same_password' ? 'same' : error.code === 'weak_password' ? 'short' : 'failed' };
  return { ok: true };
}

export type ResetState = { sent?: true; error?: 'missing' };

/**
 * "Lupa kata sandi?": asks Supabase Auth to email a reset link (supabase/templates/recovery.html
 * → /auth/callback?type=recovery → /akun/sandi). Every outcome except an empty field gets the same
 * answer, so the form cannot tell who is registered: Supabase's own per-account cooldown (429,
 * which only existing accounts hit) and this action's per-address limit both answer "sent" too,
 * and are only logged.
 */
export async function requestPasswordReset(_prev: ResetState, form: FormData): Promise<ResetState> {
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !email.includes('@')) return { error: 'missing' };
  const ip = clientIp(new Request('http://localhost/', { headers: await headers() }));
  const take = ip ? resetLimits.perIp.take(ip) : resetLimits.shared.take('shared');
  if (!take.ok) {
    console.warn('password reset: rate limited for this client address; answered as sent');
    return { sent: true };
  }
  let redirectTo: string;
  try {
    redirectTo = `${await siteOrigin()}/auth/callback?next=/akun/sandi`;
  } catch (e) {
    console.error(`password reset: ${e instanceof Error ? e.message : 'no site origin'}`);
    return { sent: true };
  }
  const sb = await createClient();
  try {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) console.warn(`password reset not sent (${error.code ?? error.status ?? 'unknown'}); answered as sent`);
  } catch (e) {
    // network failure or similar: logged without the address, answered like every other outcome
    console.warn(`password reset not sent (${e instanceof Error ? e.name : 'unknown error'}); answered as sent`);
  }
  return { sent: true };
}
