'use client';

import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { signOut } from '@/app/actions';
import { getT, type Lang } from '@/i18n';
import type { Membership } from '@/lib/access';
import { SECTIONS } from '@/lib/sections';
import { Icon, type IconName } from './icons';
import { LangToggle } from './lang-toggle';
import { StarMark, StarPattern } from './star';

type Props = { lang: Lang; email: string; memberships: Membership[]; admin: boolean };

function NavLink({ href, icon, label, active }: { href: string; icon: IconName; label: string; active: boolean }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        className={`group relative flex min-h-11 items-center lg:min-h-10 gap-3 rounded-lg px-3 text-[0.9375rem] font-medium transition-colors ${
          active ? 'bg-white/10 text-on-dark' : 'text-on-dark-muted hover:bg-white/5 hover:text-on-dark'
        }`}
      >
        <span aria-hidden="true" className={`absolute top-2 bottom-2 -left-3 w-1 rounded-r-full ${active ? 'bg-turmeric' : 'bg-transparent'}`} />
        <Icon name={icon} className={`size-5 flex-none ${active ? 'text-turmeric' : ''}`} />
        <span className="truncate">{label}</span>
      </Link>
    </li>
  );
}

/**
 * The app shell's navigation: a fixed sidebar from 1024 px, a top bar with a disclosure menu
 * below that. Reads the mosque from the URL so it can sit in the (app) layout.
 */
export function AppNav({ lang, email, memberships, admin }: Props) {
  const t = getT(lang);
  const params = useParams<{ mosqueId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const switcherId = useId();

  const current = memberships.find((m) => m.mosqueId === params.mosqueId);
  const base = current ? `/m/${current.mosqueId}` : null;

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const groups = [
    { label: t('nav.groupContent'), items: SECTIONS.filter((s) => s.group === 'content') },
    { label: t('nav.groupMosque'), items: SECTIONS.filter((s) => s.group === 'mosque') },
  ];

  return (
    <div className="on-dark relative isolate bg-indigo-deep text-on-dark lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
      <StarPattern size={120} opacity={0.06} className="-z-10 text-on-dark" />

      {/* Brand row; the menu button only below 1024 px. */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6 lg:pt-6 lg:pb-4">
        <Link href={base ?? '/'} className="flex min-w-0 items-center gap-3 rounded-lg">
          <StarMark className="size-9 flex-none text-turmeric" />
          <span className="min-w-0">
            <span className="block truncate font-display text-[1.0625rem] leading-tight font-bold">{t('app.name')}</span>
            <span className="block truncate text-xs text-on-dark-muted">{t('app.tagline')}</span>
          </span>
        </Link>
        <button
          ref={menuButton}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-white/15 px-3 text-sm font-semibold lg:hidden"
        >
          <Icon name={open ? 'close' : 'menu'} />
          <span>{t('nav.menu')}</span>
        </button>
      </div>

      <div id={panelId} className={`${open ? 'flex' : 'hidden'} flex-col border-t border-white/10 lg:flex lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:border-0`}>
        {memberships.length > 1 ? (
          <div className="px-4 pt-4 lg:px-6 lg:pt-0">
            <label htmlFor={switcherId} className="eyebrow mb-1.5 block text-on-dark-muted">
              {t('switcher.label')}
            </label>
            <select
              id={switcherId}
              value={current?.mosqueId ?? ''}
              onChange={(e) => e.target.value && router.push(`/m/${e.target.value}`)}
              className="min-h-11 w-full rounded-lg border border-white/20 bg-indigo px-3 font-semibold text-on-dark"
            >
              {!current && <option value="">—</option>}
              {memberships.map((m) => (
                <option key={m.mosqueId} value={m.mosqueId}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        ) : current ? (
          <div className="px-4 pt-4 lg:px-6 lg:pt-0">
            <p className="eyebrow text-on-dark-muted">{t(`role.${current.role}`)}</p>
            <p className="mt-1 font-display text-lg leading-snug font-semibold">{current.name}</p>
          </div>
        ) : null}

        <nav aria-label={t('nav.label')} className="flex-1 px-4 py-4 lg:px-6 lg:py-3">
          {base && (
            <>
              <ul className="grid gap-0.5">
                <NavLink href={base} icon="overview" label={t('nav.overview')} active={pathname === base} />
              </ul>
              {groups.map((g) => (
                <div key={g.label} className="mt-5 lg:mt-4">
                  <p className="eyebrow mb-1.5 px-3 text-on-dark-muted/80">{g.label}</p>
                  <ul className="grid gap-0.5">
                    {g.items.map((s) => {
                      const href = `${base}/${s.slug}`;
                      return <NavLink key={s.slug} href={href} icon={s.icon} label={t(`nav.${s.slug}`)} active={pathname.startsWith(href)} />;
                    })}
                  </ul>
                </div>
              ))}
            </>
          )}
          {admin && (
            <div className={base ? 'mt-5' : ''}>
              <p className="eyebrow mb-1.5 px-3 text-on-dark-muted/80">{t('nav.groupPlatform')}</p>
              <ul className="grid gap-0.5">
                <NavLink href="/admin" icon="admin" label={t('nav.admin')} active={pathname.startsWith('/admin')} />
              </ul>
            </div>
          )}
        </nav>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 border-t border-white/10 px-4 py-4 lg:px-6">
          <LangToggle lang={lang} t={t} dark />
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-xs text-on-dark-muted">
              <span className="block">{t('account.signedInAs')}</span>
              <span className="block truncate text-sm font-medium text-on-dark" title={email}>{email}</span>
              <Link href="/akun/sandi" aria-current={pathname === '/akun/sandi' ? 'page' : undefined} className="mt-0.5 inline-block text-xs font-semibold text-on-dark underline underline-offset-2 hover:text-turmeric">
                {t('account.password')}
              </Link>
            </p>
            <form action={signOut}>
              <button type="submit" className="flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-on-dark-muted hover:bg-white/5 hover:text-on-dark">
                <Icon name="logout" className="size-4" />
                {t('account.signOut')}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
