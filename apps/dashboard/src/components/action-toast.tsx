'use client';

import { useEffect } from 'react';
import { getT, type Lang } from '@/i18n';
import type { ActionResult, AdminSaveResult } from '@/lib/save-result';
import { Icon } from './icons';

export type Notice = ActionResult | AdminSaveResult;

/**
 * The outcome of an action that is not a plain "save and send" (pairing, members, Admin Platform):
 * its message, or the problems in plain language. Successes fade after a few seconds; failures
 * (and partial republishes) stay until closed. Same look as SaveToast.
 */
export function ActionToast({ result, lang, onClose }: { result: Notice | null; lang: Lang; onClose: () => void }) {
  const t = getT(lang);
  const clean = !!result && result.ok && !('failures' in result && result.failures.length > 0);
  useEffect(() => {
    if (!clean) return;
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
  }, [clean, result, onClose]);
  if (!result) return null;

  let title: string;
  let lines: string[] = [];
  if (!result.ok) {
    title = result.issues.length === 1 ? result.issues[0]!.message[lang] : t('admin.notSaved');
    if (result.issues.length > 1) lines = result.issues.map((i) => i.message[lang]);
  } else if ('message' in result) {
    title = result.message[lang];
  } else if (result.failures.length === 0) {
    title = t('admin.saved', { n: result.published });
  } else {
    title = t('admin.savedSome', { n: result.published, m: result.failures.length });
    lines = result.failures.map((f) => `${f.name}: ${f.issues.map((i) => i.message[lang]).join(' ')}`);
  }

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-6 sm:justify-end">
      <div
        role={clean ? 'status' : 'alert'}
        className={`on-dark pointer-events-auto w-full max-w-md rounded-2xl px-4 py-3.5 shadow-lg ${clean ? 'bg-indigo-deep text-on-dark' : 'bg-danger text-white'}`}
      >
        <div className="flex items-start gap-3">
          <Icon name={clean ? 'check' : 'alert'} className="mt-0.5 size-5 flex-none" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold [overflow-wrap:anywhere]">{title}</p>
            {lines.length > 0 && (
              <ul className="mt-2 grid gap-1.5 text-sm">
                {lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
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
