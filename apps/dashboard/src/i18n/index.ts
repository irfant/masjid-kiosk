import { en } from './en';
import { id, type MessageKey } from './id';

export type { MessageKey } from './id';
export type Lang = 'id' | 'en';
export const LANGS: readonly Lang[] = ['id', 'en'];
/** Cookie holding the UI language; Indonesian when absent. */
export const LANG_COOKIE = 'lang';

const messages: Record<Lang, Record<MessageKey, string>> = { id, en };

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function parseLang(v: string | undefined | null): Lang {
  return v === 'en' ? 'en' : 'id';
}

/** The translator for a language. `{name}` placeholders are filled from `vars`. */
export function getT(lang: Lang): T {
  const dict = messages[lang];
  return (key, vars) => {
    const s = dict[key];
    return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
  };
}
