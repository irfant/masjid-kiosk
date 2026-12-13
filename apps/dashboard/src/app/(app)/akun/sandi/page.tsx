import type { Metadata } from 'next';
import { PageHeader } from '@/components/form-bits';
import { PasswordForm } from '@/components/password-form';
import { getServerT } from '@/i18n/server';
import { requireUser } from '@/lib/access';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('password.title') };
}

/** Set or change the signed-in user's password. Invitation and reset links land here. */
export default async function PasswordPage() {
  const user = await requireUser('/akun/sandi');
  const { lang, t } = await getServerT();
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={user.email ?? ''} title={t('password.title')} intro={t('password.intro')} />
      <PasswordForm lang={lang} email={user.email ?? ''} />
    </div>
  );
}
