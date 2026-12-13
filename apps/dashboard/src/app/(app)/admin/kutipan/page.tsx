import type { Metadata } from 'next';
import { PlatformQuotes } from '@/components/admin/platform-quotes';
import { ListLimitNote } from '@/components/list-limit';
import { getServerT } from '@/i18n/server';
import { requirePlatformAdmin } from '@/lib/access';
import { listPlatformQuotesAdmin } from '@/lib/admin/data';
import { listLimit } from '@/lib/paging';
import { AdminShell } from '../admin-shell';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: `${t('admin.nav.kutipan')} · ${t('nav.admin')}` };
}

export default async function AdminQuotesPage({ searchParams }: { searchParams: Promise<{ n?: string | string[] }> }) {
  await requirePlatformAdmin();
  const limit = listLimit((await searchParams).n);
  const [{ lang, t }, quotes] = await Promise.all([getServerT(), listPlatformQuotesAdmin(limit)]);
  return (
    <AdminShell t={t} title={t('admin.nav.kutipan')} intro={t('admin.kutipan.intro')}>
      <PlatformQuotes lang={lang} quotes={quotes.rows} />
      <ListLimitNote t={t} shown={limit} more={quotes.more} basePath="/admin/kutipan" />
    </AdminShell>
  );
}
