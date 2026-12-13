import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import { LangToggle } from '@/components/lang-toggle';
import { StarMark } from '@/components/star';
import { getServerT } from '@/i18n/server';
import { ForgotForm } from './forgot-form';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('forgot.title') };
}

/** "Lupa kata sandi?": asks for a reset link by email. Reachable without a session. */
export default async function ForgotPage() {
  const { lang, t } = await getServerT();
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 py-8">
      <div className="flex items-center justify-between gap-4">
        <StarMark className="size-10 text-soga" inner="var(--chalk)" />
        <div className="w-full max-w-60">
          <LangToggle lang={lang} t={t} />
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-center py-10">
        <h1 className="text-4xl leading-tight font-extrabold">{t('forgot.title')}</h1>
        <p className="mt-3 mb-8 text-ink-muted">{t('forgot.intro')}</p>
        <ForgotForm lang={lang} />
        <Link href="/login" className="link mt-8 inline-flex items-center gap-2 self-start">
          <Icon name="arrow" className="size-4 rotate-180" />
          {t('forgot.back')}
        </Link>
      </div>
    </main>
  );
}
