import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/form-bits';
import { ScreensManager } from '@/components/screens-manager';
import { getServerT } from '@/i18n/server';
import { canManage, requireMember } from '@/lib/access';
import { loadScreensPage } from '@/lib/screens/data';
import { phonesOf } from '@/lib/screens/display';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.layar') };
}

export default async function LayarPage({ params }: { params: Promise<{ mosqueId: string }> }) {
  const { mosqueId } = await params;
  const { role } = await requireMember(mosqueId);
  const [{ lang, t }, data] = await Promise.all([getServerT(), loadScreensPage(mosqueId)]);
  if (!data) notFound();
  const manage = canManage(role); // the actions check again on the server

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={data.mosque.name} title={t('nav.layar')} intro={t('layar.intro')} />
      {!manage && (
        <p role="status" className="mb-6 max-w-3xl rounded-xl bg-turmeric-wash px-4 py-3 font-medium text-soga">
          {t('layar.readonly')}
        </p>
      )}
      <ScreensManager
        lang={lang}
        mosqueId={mosqueId}
        tz={data.mosque.timezone}
        screens={data.screens}
        devices={data.devices}
        published={data.published}
        phones={phonesOf(data.devices, new Date())}
        canManage={manage}
        now={Date.now()}
      />
    </div>
  );
}
