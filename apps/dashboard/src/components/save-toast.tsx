'use client';

import { useEffect } from 'react';
import { getT, type Lang } from '@/i18n';
import { fieldIdForPath, type SaveResult } from '@/lib/save-result';
import { Icon } from './icons';

/**
 * The result of a save, as a toast: "Tersimpan dan dikirim ke layar (versi n)" (gone after a few
 * seconds), or the problems in plain language, each linking to its field. Failures stay until closed.
 */
export function SaveToast({ result, lang, onClose }: { result: SaveResult | null; lang: Lang; onClose: () => void }) {
  const t = getT(lang);
  useEffect(() => {
    if (!result?.ok) return;
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
  }, [result, onClose]);

  if (!result) return null;
  const goTo = (e: React.MouseEvent, fieldId: string) => {
    const el = document.getElementById(fieldId);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.focus({ preventScroll: true });
  };

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-6 sm:justify-end">
      <div
        role={result.ok ? 'status' : 'alert'}
        className={`on-dark pointer-events-auto w-full max-w-md rounded-2xl px-4 py-3.5 shadow-lg ${result.ok ? 'bg-indigo-deep text-on-dark' : 'bg-danger text-white'}`}
      >
        <div className="flex items-start gap-3">
          <Icon name={result.ok ? 'check' : 'alert'} className="mt-0.5 size-5 flex-none" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{result.ok ? t('save.ok', { n: result.version }) : result.saved ? t('save.savedNotSent') : t('save.notSaved')}</p>
            {!result.ok && (
              <ul className="mt-2 grid gap-1.5 text-sm">
                {result.issues.map((i, n) => {
                  const f = fieldIdForPath(i.path);
                  return (
                    <li key={n}>
                      {i.message[lang]}{' '}
                      {f && (
                        <a href={`#${f}`} onClick={(e) => goTo(e, f)} className="font-bold underline underline-offset-2">
                          {t('save.goto')}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={t('save.close')} className="-m-1.5 grid size-9 flex-none place-items-center rounded-lg hover:bg-white/15">
            <Icon name="close" className="size-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
