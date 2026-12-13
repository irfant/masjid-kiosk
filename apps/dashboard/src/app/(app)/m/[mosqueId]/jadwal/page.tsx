import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/form-bits';
import { PrayerSettingsForm } from '@/components/prayer-settings-form';
import { getServerT } from '@/i18n/server';
import { requireMember } from '@/lib/access';
import { draftFromStored } from '@/lib/prayer-settings';
import { loadMosque, loadStoredSettings } from '@/lib/settings-data';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.jadwal') };
}

export default async function JadwalPage({ params }: { params: Promise<{ mosqueId: string }> }) {
  const { mosqueId } = await params;
  await requireMember(mosqueId); // editors may edit prayer settings; RLS enforces it
  const [{ lang, t }, mosque, settings] = await Promise.all([getServerT(), loadMosque(mosqueId), loadStoredSettings(mosqueId)]);
  if (!mosque || !settings) notFound();
  const { lang_primary: _p, lang_secondary: _s, theme_id: _t, ...forPrayer } = mosque;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t('nav.jadwal')} intro={t('jadwal.intro')} />
      <PrayerSettingsForm
        lang={lang}
        mosqueId={mosqueId}
        mosque={forPrayer}
        stored={{ prayer: settings.prayer, quiet: settings.quiet }}
        initial={draftFromStored(settings)}
        initialNow={Date.now()}
      />
    </div>
  );
}
