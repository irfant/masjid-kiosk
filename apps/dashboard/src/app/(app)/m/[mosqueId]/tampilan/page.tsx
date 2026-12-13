import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader, SectionCard } from '@/components/form-bits';
import { ThemePicker } from '@/components/theme-picker';
import { TvPreview } from '@/components/tv-preview';
import { getServerT } from '@/i18n/server';
import { canManage, requireMember } from '@/lib/access';
import { listScreens, previewScreenKey } from '@/lib/content/data';
import { loadMosque, loadThemeCards } from '@/lib/settings-data';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.tampilan') };
}

export default async function TampilanPage({ params }: { params: Promise<{ mosqueId: string }> }) {
  const { mosqueId } = await params;
  const { role } = await requireMember(mosqueId);
  const [{ lang, t }, mosque, themes, screens] = await Promise.all([getServerT(), loadMosque(mosqueId), loadThemeCards(), listScreens(mosqueId)]);
  if (!mosque) notFound();
  const readOnly = !canManage(role); // owners and platform admins choose; RLS enforces it too

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t('nav.tampilan')} intro={t('tampilan.intro')} />
      {readOnly && (
        <p role="status" className="mb-6 max-w-3xl rounded-xl bg-turmeric-wash px-4 py-3 font-medium text-soga">
          {t('tampilan.readonly')}
        </p>
      )}
      <ThemePicker lang={lang} mosqueId={mosqueId} themes={themes} selected={mosque.theme_id} readOnly={readOnly} />

      <div className="mt-8">
        <SectionCard id="tv-preview-title" title={t('tampilan.previewTitle')}>
          <div className="max-w-4xl">
            <TvPreview mosqueId={mosqueId} screenKey={previewScreenKey(screens)} name={mosque.name} t={t} />
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
