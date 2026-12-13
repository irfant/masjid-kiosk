import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MediaGrid } from '@/components/media-grid';
import { PageHeader } from '@/components/form-bits';
import { Uploader } from '@/components/uploader';
import { getServerT } from '@/i18n/server';
import { requireMember } from '@/lib/access';
import { listMedia } from '@/lib/media/data';
import { loadMosque } from '@/lib/settings-data';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.media') };
}

/** Photos and videos for the slideshow. Any member (owner or editor) may upload and arrange them. */
export default async function Page({ params }: { params: Promise<{ mosqueId: string }> }) {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  const [{ lang, t }, mosque, items] = await Promise.all([getServerT(), loadMosque(mosqueId), listMedia(mosqueId)]);
  if (!mosque) notFound();
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t('nav.media')} intro={t('media.intro')} />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Uploader lang={lang} mosqueId={mosqueId} />
        <div className="min-w-0">
          <MediaGrid lang={lang} mosqueId={mosqueId} items={items} />
        </div>
      </div>
    </div>
  );
}
