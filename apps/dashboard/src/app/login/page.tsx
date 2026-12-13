import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LangToggle } from '@/components/lang-toggle';
import { StarMark, StarPattern } from '@/components/star';
import { getServerT } from '@/i18n/server';
import { safeNext } from '@/lib/access';
import { createClient } from '@/lib/supabase/server';
import { LoginForm } from './login-form';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('login.submit') };
}

/** The six prayer marks on the sky arc, as on the TV (decorative). */
function SkyArc() {
  const marks = [0.06, 0.2, 0.42, 0.6, 0.8, 0.94];
  const y = (x: number) => 230 - Math.sin(Math.PI * x) * 190;
  return (
    <svg viewBox="0 0 1000 260" className="w-full" aria-hidden="true" focusable="false">
      <path
        d={`M 20 ${y(0)} ${Array.from({ length: 41 }, (_, i) => `L ${20 + i * 24} ${y(i / 40).toFixed(1)}`).join(' ')}`}
        fill="none"
        stroke="currentColor"
        strokeOpacity=".4"
        strokeWidth="2.5"
        strokeDasharray="2 10"
        strokeLinecap="round"
      />
      <line x1="0" x2="1000" y1="236" y2="236" stroke="currentColor" strokeOpacity=".18" strokeWidth="1.5" />
      {marks.map((m, i) => (
        <circle key={m} cx={20 + m * 960} cy={y(m)} r={i === 3 ? 11 : 6} fill={i === 3 ? 'var(--turmeric)' : 'currentColor'} fillOpacity={i === 3 ? 1 : 0.55} />
      ))}
    </svg>
  );
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const sb = await createClient();
  const { data } = await sb.auth.getUser();
  if (data.user) redirect(next);
  const { lang, t } = await getServerT();

  return (
    <main id="main" className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="on-dark relative isolate flex flex-col overflow-hidden bg-indigo-deep px-6 pt-7 pb-8 text-on-dark sm:px-10 lg:px-14 lg:py-12">
        <StarPattern size={148} opacity={0.09} className="-z-10 text-on-dark" />
        <div aria-hidden="true" className="absolute -right-24 -bottom-40 -z-10 size-[30rem] rounded-full bg-indigo opacity-70 blur-3xl" />
        <div className="flex items-center gap-3">
          <StarMark className="size-10 text-turmeric" />
          <div>
            <p className="font-display text-lg leading-tight font-bold">{t('app.name')}</p>
            <p className="text-sm text-on-dark-muted">{t('app.tagline')}</p>
          </div>
        </div>
        <div className="mt-8 hidden flex-1 flex-col justify-end lg:flex">
          <div className="text-on-dark">
            <SkyArc />
          </div>
          <p className="mt-10 max-w-md font-display text-5xl leading-[1.02] font-extrabold tracking-tight text-balance">{t('login.heroTitle')}</p>
          <p className="mt-5 max-w-md text-lg text-on-dark-muted">{t('login.heroBody')}</p>
        </div>
      </section>

      <section className="flex flex-col px-6 py-8 sm:px-10 lg:px-16 lg:py-12">
        <div className="flex justify-end">
          <div className="w-full max-w-60">
            <LangToggle lang={lang} t={t} />
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <h1 className="text-4xl leading-tight font-extrabold text-balance sm:text-[2.75rem]">{t('login.title')}</h1>
          <p className="mt-3 mb-8 text-ink-muted">{t('login.intro')}</p>
          <LoginForm lang={lang} next={next} linkFailed={sp.error === 'link'} />
          <p className="mt-6 border-t border-line pt-5 text-sm text-ink-muted">{t('login.help')}</p>
        </div>
      </section>
    </main>
  );
}
