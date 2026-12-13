import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Icon } from '@/components/icons';
import { StarMark } from '@/components/star';
import { getServerT } from '@/i18n/server';
import { isPlatformAdmin, listAccessibleMosques, requireUser } from '@/lib/access';
import { PICKER_LIMIT } from '@/lib/paging';

/**
 * Home. Members go to their first mosque. Platform admins get a picker of every mosque (RLS lets
 * them read all). Anyone else sees why there is nothing here yet.
 */
export default async function Home() {
  const user = await requireUser();
  const admin = await isPlatformAdmin();
  const mosques = await listAccessibleMosques(user.id, admin);
  if (!admin && mosques[0]) redirect(`/m/${mosques[0].mosqueId}`);
  const { t } = await getServerT();

  if (admin) {
    return (
      <div className="mx-auto max-w-3xl px-4 pt-8 pb-16 sm:px-8 lg:pt-12">
        <p className="eyebrow text-soga">{t('nav.admin')}</p>
        <h1 className="mt-2 text-4xl font-extrabold">{t('picker.title')}</h1>
        <p className="mt-3 text-lg text-ink-muted">{t('picker.intro')}</p>
        {mosques.length === 0 ? (
          <p className="mt-8 text-ink-muted">{t('picker.none')}</p>
        ) : (
          <ul className="mt-8 border-t border-line">
            {mosques.slice(0, PICKER_LIMIT).map((m) => (
              <li key={m.mosqueId} className="border-b border-line">
                <Link href={`/m/${m.mosqueId}`} className="group flex items-center gap-4 px-2 py-4 transition-colors hover:bg-paper sm:px-4">
                  <StarMark className="size-8 flex-none text-indigo" inner="var(--chalk)" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-display text-lg font-semibold">{m.name}</span>
                    <span className="block text-sm text-ink-muted">{t(`role.${m.role}`)}</span>
                  </span>
                  <Icon name="arrow" className="size-4 flex-none text-ink-muted transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {mosques.length > PICKER_LIMIT && (
          <p className="mt-4 text-sm text-ink-muted">
            {t('picker.more', { n: PICKER_LIMIT })}{' '}
            <Link href="/admin/masjid" className="font-semibold text-indigo underline underline-offset-4">
              {t('picker.allMosques')}
            </Link>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-8">
      <StarMark className="size-12 text-soga" inner="var(--chalk)" />
      <h1 className="mt-6 text-4xl font-extrabold">{t('empty.noMosqueTitle')}</h1>
      <p className="mt-4 text-lg text-ink-muted">{t('empty.noMosque')}</p>
    </div>
  );
}
