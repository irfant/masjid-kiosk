'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { LANG_COOKIE, parseLang } from '@/i18n';
import { createClient } from '@/lib/supabase/server';

/** Language toggle: stores the choice in the `lang` cookie for a year. */
export async function setLang(formData: FormData): Promise<void> {
  const lang = parseLang(String(formData.get('lang') ?? ''));
  (await cookies()).set(LANG_COOKIE, lang, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: false });
  revalidatePath('/', 'layout');
}

export async function signOut(): Promise<void> {
  const sb = await createClient();
  await sb.auth.signOut();
  redirect('/login');
}
