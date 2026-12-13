import type { Metadata } from 'next';
import Link from 'next/link';
import { MosqueForm } from '@/components/admin/mosque-form';
import { SectionCard } from '@/components/form-bits';
import { Icon } from '@/components/icons';
import { getServerT } from '@/i18n/server';
import { requirePlatformAdmin } from '@/lib/access';
import { listAllMosques } from '@/lib/admin/data';
import { pageNumber } from '@/lib/paging';
import { tzLabel } from '@/lib/format';
import { AdminShell } from '../admin-shell';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: `${t('admin.nav.masjid')} · ${t('nav.admin')}` };
}

export default async function AdminMosquesPage({ searchParams }: { searchParams: Promise<{ hal?: string | string[] }> }) {
  await requirePlatformAdmin();
  const [{ lang, t }, list] = await Promise.all([getServerT(), listAllMosques(pageNumber((await searchParams).hal))]);
  const { mosques, page, pages } = list;
  return (
    <AdminShell t={t} title={t('admin.nav.masjid')} intro={t('admin.masjid.intro')}>
      <div className="grid gap-8">
        <section aria-labelledby="mosques-title">
          <h2 id="mosques-title" className="sr-only">
            {t('admin.masjid.list')}
          </h2>
          {mosques.length === 0 ? (
            <p className="text-ink-muted">{t('admin.masjid.none')}</p>
          ) : (
            <ul aria-label={t('admin.masjid.list')} className="border-t border-line">
              {mosques.map((m) => (
                <li key={m.id} data-mosque-id={m.id} className="border-b border-line">
                  <Link href={`/m/${m.id}`} aria-label={t('admin.masjid.open', { name: m.name })} className="group flex items-center gap-4 px-2 py-4 transition-colors hover:bg-paper sm:px-4">
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-lg font-semibold">{m.name}</span>
                      <span className="block text-sm text-ink-muted">
                        {[m.place, tzLabel(m.timezone), t('admin.masjid.screens', { n: m.screens }), m.version > 0 ? t('admin.masjid.version', { v: m.version }) : t('admin.masjid.never')]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <Icon name="arrow" className="size-4 flex-none text-ink-muted transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <nav aria-label={t('admin.masjid.list')} className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              {page > 1 && (
                <Link href={`/admin/masjid?hal=${page - 1}`} className="inline-flex min-h-11 items-center font-semibold text-indigo underline underline-offset-4">
                  {t('list.prev')}
                </Link>
              )}
              <span className="text-ink-muted">{t('list.page', { page, pages })}</span>
              {page < pages && (
                <Link href={`/admin/masjid?hal=${page + 1}`} className="inline-flex min-h-11 items-center font-semibold text-indigo underline underline-offset-4">
                  {t('list.next')}
                </Link>
              )}
            </nav>
          )}
        </section>
        <SectionCard id="create-mosque-title" title={t('admin.masjid.createTitle')} help={t('admin.masjid.createHelp')}>
          <MosqueForm lang={lang} />
        </SectionCard>
      </div>
    </AdminShell>
  );
}
