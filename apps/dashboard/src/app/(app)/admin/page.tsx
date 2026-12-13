import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/form-bits';
import { Icon, type IconName } from '@/components/icons';
import { getServerT } from '@/i18n/server';
import { requirePlatformAdmin } from '@/lib/access';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.admin') };
}

const PARTS: { slug: 'masjid' | 'kutipan' | 'berita' | 'tema'; icon: IconName }[] = [
  { slug: 'masjid', icon: 'profil' },
  { slug: 'kutipan', icon: 'kutipan' },
  { slug: 'berita', icon: 'pengumuman' },
  { slug: 'tema', icon: 'tampilan' },
];

export default async function AdminPage() {
  await requirePlatformAdmin();
  const { t } = await getServerT();
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={t('nav.groupPlatform')} title={t('nav.admin')} intro={t('admin.intro')} />
      <nav aria-label={t('admin.sections')}>
        <ul className="grid border-t border-line sm:grid-cols-2">
          {PARTS.map((p) => (
            <li key={p.slug} className="border-b border-line sm:odd:border-r">
              <Link href={`/admin/${p.slug}`} className="group flex items-center gap-4 px-2 py-5 transition-colors hover:bg-paper sm:px-4">
                <span className="grid size-11 flex-none place-items-center rounded-xl bg-indigo text-chalk transition-colors group-hover:bg-turmeric group-hover:text-indigo-deep">
                  <Icon name={p.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-lg font-semibold">{t(`admin.nav.${p.slug}`)}</span>
                  <span className="block text-sm text-ink-muted">{t(`admin.desc.${p.slug}`)}</span>
                </span>
                <Icon name="arrow" className="size-4 flex-none text-ink-muted transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
