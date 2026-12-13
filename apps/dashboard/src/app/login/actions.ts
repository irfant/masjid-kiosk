'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { signInLimits } from '@/lib/account/limits';
import { safeNext } from '@/lib/access';
import { clientIp } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';

export type SignInState = { error?: 'invalid' | 'missing' | 'unavailable' | 'limited'; email?: string };

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return { error: 'missing', email };

  // Per-address limit on FAILED sign-ins (lib/account/limits.ts). Once reached, nothing is sent
  // to Supabase and the answer is the same whatever the email or password: it tells nothing.
  const ip = clientIp(new Request('http://localhost/', { headers: await headers() }));
  const [limiter, key] = ip ? [signInLimits.perIp, ip] : [signInLimits.shared, 'shared'];
  if (!limiter.peek(key).ok) {
    console.warn('sign-in: too many failed attempts from this client address; refused before Supabase');
    return { error: 'limited', email };
  }

  const sb = await createClient();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    // 400 = wrong email or password (Supabase does not say which); anything else is an outage.
    const status = (error as { status?: number }).status;
    const invalid = status === 400 || error.code === 'invalid_credentials';
    if (invalid) limiter.take(key);
    return { error: invalid ? 'invalid' : 'unavailable', email };
  }
  redirect(safeNext(String(formData.get('next') ?? '')));
}
