import type { ReactNode } from 'react';
import { AppNav } from '@/components/app-nav';
import { getLang } from '@/i18n/server';
import { isPlatformAdmin, listAccessibleMosques, requireUser } from '@/lib/access';

/** Signed-in shell: navigation (sidebar or top bar) and the page. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const [admin, lang] = await Promise.all([isPlatformAdmin(), getLang()]);
  const memberships = await listAccessibleMosques(user.id, admin);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)]">
      <AppNav lang={lang} email={user.email ?? ''} memberships={memberships} admin={admin} />
      <main id="main" tabIndex={-1} className="min-w-0 outline-none">
        {children}
      </main>
    </div>
  );
}
