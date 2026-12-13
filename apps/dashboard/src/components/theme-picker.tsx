'use client';

import { useState, useTransition } from 'react';
import { getT, type Lang } from '@/i18n';
import type { SaveResult } from '@/lib/save-result';
import { chooseTheme } from '@/lib/settings-actions';
import type { ThemeCard } from '@/lib/settings-data';
import { Icon } from './icons';
import { SaveToast } from './save-toast';

type Props = { lang: Lang; mosqueId: string; themes: ThemeCard[]; selected: string; readOnly: boolean };

/** The shipped themes as cards. The selected one is highlighted; choosing one saves and publishes. */
export function ThemePicker({ lang, mosqueId, themes, selected, readOnly }: Props) {
  const t = getT(lang);
  const [current, setCurrent] = useState(selected);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, start] = useTransition();

  function choose(id: string) {
    setBusy(id);
    start(async () => {
      try {
        const r = await chooseTheme({ mosqueId, themeId: id });
        setResult(r);
        // saved (even when publishing failed) means the mosque now uses it
        if (r.ok || r.saved) setCurrent(id);
      } catch {
        setResult({ ok: false, saved: false, issues: [{ path: '', message: { id: getT('id')('save.error'), en: getT('en')('save.error') } }] });
      }
      setBusy(null);
    });
  }

  return (
    <>
      <ul aria-label={t('tampilan.themes')} className="grid gap-5 md:grid-cols-3">
        {themes.map((th) => {
          const active = th.id === current;
          return (
            <li
              key={th.id}
              data-theme-id={th.id}
              data-selected={active ? 'true' : 'false'}
              className={`flex flex-col overflow-hidden rounded-[1.25rem] bg-paper ${active ? 'ring-4 ring-turmeric' : 'border border-line'}`}
            >
              <div role="img" aria-label={t('tampilan.skyLabel', { name: th.name })} className="flex h-24">
                {th.sky.map((c, i) => (
                  <span key={i} className="flex-1" style={{ background: c }} />
                ))}
              </div>
              <div className="flex flex-1 flex-col gap-1 p-5">
                <h3 className="flex items-center justify-between gap-2 text-xl font-bold">
                  {th.name}
                  {active && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-turmeric px-2.5 py-1 font-sans text-xs font-bold tracking-normal text-indigo-deep">
                      <Icon name="check" className="size-3.5" />
                      {t('tampilan.active')}
                    </span>
                  )}
                </h3>
                <p className="text-sm text-ink-muted">{t('tampilan.fonts', { display: th.display, body: th.body })}</p>
                {!readOnly && !active && (
                  <button
                    type="button"
                    onClick={() => choose(th.id)}
                    disabled={pending}
                    aria-label={`${t('tampilan.use')}: ${th.name}`}
                    className="btn-primary mt-4 self-start"
                  >
                    {busy === th.id ? t('save.saving') : t('tampilan.use')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <SaveToast result={result} lang={lang} onClose={() => setResult(null)} />
    </>
  );
}
