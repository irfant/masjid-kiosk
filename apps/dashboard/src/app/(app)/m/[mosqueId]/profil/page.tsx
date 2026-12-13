import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/form-bits';
import { NetworkForm } from '@/components/network-form';
import { ProfileForm } from '@/components/profile-form';
import { getServerT } from '@/i18n/server';
import { canManage, requireMember } from '@/lib/access';
import { loadMosque, loadNetwork } from '@/lib/settings-data';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.profil') };
}

export default async function ProfilPage({ params }: { params: Promise<{ mosqueId: string }> }) {
  const { mosqueId } = await params;
  const { role } = await requireMember(mosqueId);
  const [{ lang, t }, mosque] = await Promise.all([getServerT(), loadMosque(mosqueId)]);
  if (!mosque) notFound();
  const readOnly = !canManage(role); // owners and platform admins edit; RLS enforces it too
  const network = readOnly ? null : await loadNetwork(mosqueId, mosque.name); // owner-only table

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t('nav.profil')} intro={t('profil.intro')} />
      {readOnly && (
        <p role="status" className="mb-6 max-w-3xl rounded-xl bg-turmeric-wash px-4 py-3 font-medium text-soga">
          {t('profil.readonly')}
        </p>
      )}
      <ProfileForm
        lang={lang}
        mosqueId={mosqueId}
        readOnly={readOnly}
        initial={{
          name: mosque.name,
          place: mosque.place,
          lat: String(mosque.lat),
          lng: String(mosque.lng),
          timezone: mosque.timezone,
          langPrimary: mosque.lang_primary,
          langSecondary: mosque.lang_secondary ?? '',
        }}
      />
      {network && <NetworkForm lang={lang} mosqueId={mosqueId} initial={network} />}
    </div>
  );
}
