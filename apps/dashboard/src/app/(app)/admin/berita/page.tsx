import type { Metadata } from 'next';
import { NewsManager } from '@/components/admin/news-manager';
import { ListLimitNote } from '@/components/list-limit';
import { getServerT } from '@/i18n/server';
import { requirePlatformAdmin } from '@/lib/access';
import { listNews } from '@/lib/admin/data';
import { listLimit } from '@/lib/paging';
import { AdminShell } from '../admin-shell';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: `${t('admin.nav.berita')} · ${t('nav.admin')}` };
}

export default async function AdminNewsPage({ searchParams }: { searchParams: Promise<{ n?: string | string[] }> }) {
  await requirePlatformAdmin();
  const limit = listLimit((await searchParams).n);
  const [{ lang, t }, news] = await Promise.all([getServerT(), listNews(limit)]);
  return (
    <AdminShell t={t} title={t('admin.nav.berita')} intro={t('admin.berita.intro')}>
      <NewsManager lang={lang} news={news.rows} />
      <ListLimitNote t={t} shown={limit} more={news.more} basePath="/admin/berita" />
    </AdminShell>
  );
}
