import 'server-only';
import { cookies } from 'next/headers';
import { getT, LANG_COOKIE, parseLang, type Lang, type T } from './index';

/** The UI language from the `lang` cookie (Indonesian by default). */
export async function getLang(): Promise<Lang> {
  return parseLang((await cookies()).get(LANG_COOKIE)?.value);
}

export async function getServerT(): Promise<{ lang: Lang; t: T }> {
  const lang = await getLang();
  return { lang, t: getT(lang) };
}
