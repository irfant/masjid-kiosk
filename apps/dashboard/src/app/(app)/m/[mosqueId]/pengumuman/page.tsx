import type { Metadata } from 'next';
import { ContentPage } from '@/components/content-page';
import { listLimit } from '@/lib/paging';
import { getServerT } from '@/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.pengumuman') };
}

export default async function Page({ params, searchParams }: { params: Promise<{ mosqueId: string }>; searchParams: Promise<{ n?: string | string[] }> }) {
  return <ContentPage table="announcements" mosqueId={(await params).mosqueId} limit={listLimit((await searchParams).n)} />;
}
