'use client';

import { getT, type Lang } from '@/i18n';
import type { ScreenOption } from '@/lib/content/data';

type Props = {
  lang: Lang;
  screens: readonly Pick<ScreenOption, 'key' | 'name_id' | 'name_en'>[];
  allScreens: boolean;
  selected: readonly string[];
  error?: string;
  onChange: (next: { allScreens: boolean; screens: string[] }) => void;
};

const boxes = 'flex min-h-11 items-center gap-3 rounded-xl border border-line-strong bg-white px-3.5 py-2 font-medium';

/**
 * Which screens show an announcement: "Semua layar" (stored as null) or a pick from the mosque's
 * own screens. The "Semua layar" box carries the id `f-screens`, where errors link to.
 */
export function ScreenTargets({ lang, screens, allScreens, selected, error, onChange }: Props) {
  const t = getT(lang);
  const toggle = (key: string, on: boolean) => {
    const set = new Set(selected);
    if (on) set.add(key);
    else set.delete(key);
    onChange({ allScreens: false, screens: screens.map((s) => s.key).filter((k) => set.has(k)) });
  };
  return (
    <fieldset aria-describedby={error ? 'f-screens-error' : 'f-screens-hint'} className="min-w-0">
      <legend className="text-sm font-semibold">{t('content.f.screens')}</legend>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        <label className={boxes}>
          <input
            id="f-screens"
            type="checkbox"
            className="size-5 accent-indigo"
            checked={allScreens}
            aria-invalid={error ? true : undefined}
            onChange={(e) => onChange({ allScreens: e.target.checked, screens: e.target.checked ? [] : [...selected] })}
          />
          {t('content.f.allScreens')}
        </label>
        {screens.map((s) => (
          <label key={s.key} className={boxes}>
            <input
              type="checkbox"
              className="size-5 accent-indigo"
              data-screen={s.key}
              checked={!allScreens && selected.includes(s.key)}
              onChange={(e) => toggle(s.key, e.target.checked)}
            />
            {lang === 'en' && s.name_en ? s.name_en : s.name_id}
          </label>
        ))}
      </div>
      <p id="f-screens-hint" className="mt-1.5 text-sm text-ink-muted">
        {screens.length === 0 ? t('content.screensNone') : t('content.h.screens')}
      </p>
      {error && (
        <p id="f-screens-error" className="mt-1.5 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
