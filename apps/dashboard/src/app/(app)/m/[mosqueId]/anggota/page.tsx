import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/form-bits';
import { MembersManager } from '@/components/members-manager';
import { getServerT } from '@/i18n/server';
import { canManage, requireMember } from '@/lib/access';
import { loadMembers } from '@/lib/members/data';
import { loadMosque } from '@/lib/settings-data';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.anggota') };
}

export default async function AnggotaPage({ params }: { params: Promise<{ mosqueId: string }> }) {
  const { mosqueId } = await params;
  const { user, role } = await requireMember(mosqueId);
  const [{ lang, t }, mosque] = await Promise.all([getServerT(), loadMosque(mosqueId)]);
  if (!mosque) notFound();

  if (!canManage(role)) {
    // Editors do not see other members' email addresses.
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
        <PageHeader eyebrow={mosque.name} title={t('nav.anggota')} intro={t('anggota.intro')} />
        <p role="status" className="max-w-3xl rounded-xl bg-turmeric-wash px-4 py-3 font-medium text-soga">
          {t('anggota.readonly')}
        </p>
      </div>
    );
  }

  const members = await loadMembers(mosqueId);
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t('nav.anggota')} intro={t('anggota.intro')} />
      <MembersManager lang={lang} mosqueId={mosqueId} tz={mosque.timezone} members={members} selfId={user.id} />
    </div>
  );
}
