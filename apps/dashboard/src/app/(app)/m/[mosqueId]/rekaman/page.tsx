import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ListLimitNote } from '@/components/list-limit';
import { PageHeader } from '@/components/form-bits';
import { getServerT } from '@/i18n/server';
import { requireMember } from '@/lib/access';
import { listAudio } from '@/lib/audio/data';
import { listLimit } from '@/lib/paging';
import { loadMosque } from '@/lib/settings-data';
import { Recordings } from './form';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.rekaman') };
}

/** Recordings of sermons and classes for worshippers' phones. Any member (owner or editor) may add and edit them. */
export default async function Page({ params, searchParams }: { params: Promise<{ mosqueId: string }>; searchParams: Promise<{ n?: string | string[] }> }) {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  const limit = listLimit((await searchParams).n);
  const [{ lang, t }, mosque, items] = await Promise.all([getServerT(), loadMosque(mosqueId), listAudio(mosqueId, limit)]);
  if (!mosque) notFound();
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t('nav.rekaman')} intro={t('rekaman.intro')} />
      <Recordings lang={lang} mosqueId={mosqueId} tz={mosque.timezone} items={items.rows} />
      <ListLimitNote t={t} shown={limit} more={items.more} basePath={`/m/${mosqueId}/rekaman`} />
    </div>
  );
}
