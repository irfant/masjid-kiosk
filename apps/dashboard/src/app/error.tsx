'use client';

import { getT, parseLang } from '@/i18n';

/** Unexpected errors: a calm message in the page's language and a retry. No error details shown. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = getT(parseLang(typeof document === 'undefined' ? 'id' : document.documentElement.lang));
  return (
    <main id="main" className="mx-auto max-w-xl px-6 py-20">
      <h1 className="text-4xl font-extrabold">{t('error.title')}</h1>
      <p className="mt-4 text-lg text-ink-muted">{t('error.body')}</p>
      <button type="button" onClick={reset} className="btn-primary mt-8">
        {t('error.retry')}
      </button>
    </main>
  );
}
