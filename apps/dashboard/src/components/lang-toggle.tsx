import { setLang } from '@/app/actions';
import type { Lang, T } from '@/i18n';

/** Two-option language switch; a plain form, so it works before (or without) JavaScript. */
export function LangToggle({ lang, t, dark = false }: { lang: Lang; t: T; dark?: boolean }) {
  const base = 'min-h-10 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors';
  const on = dark ? 'bg-on-dark text-indigo-deep' : 'bg-indigo text-chalk';
  const off = dark ? 'text-on-dark-muted hover:text-on-dark' : 'text-ink-muted hover:text-ink';
  return (
    <form action={setLang} className={`flex gap-1 rounded-xl p-1 ${dark ? 'bg-white/8' : 'border border-line bg-paper'}`} aria-label={t('lang.label')}>
      {(['id', 'en'] as const).map((l) => (
        <button key={l} type="submit" name="lang" value={l} aria-pressed={lang === l} aria-label={t(`lang.${l}`)} lang={l} className={`${base} ${lang === l ? on : off}`}>
          {t(`lang.${l}Short`)}
        </button>
      ))}
    </form>
  );
}
