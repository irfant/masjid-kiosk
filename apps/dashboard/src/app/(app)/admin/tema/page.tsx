import type { Metadata } from 'next';
import { Icon } from '@/components/icons';
import { getServerT } from '@/i18n/server';
import { requirePlatformAdmin } from '@/lib/access';
import { listThemeReports } from '@/lib/admin/data';
import { AdminShell } from '../admin-shell';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: `${t('admin.nav.tema')} · ${t('nav.admin')}` };
}

/** Themes, read-only, with the publisher's contrast check result. */
export default async function AdminThemesPage() {
  await requirePlatformAdmin();
  const [{ t }, themes] = await Promise.all([getServerT(), listThemeReports()]);
  return (
    <AdminShell t={t} title={t('admin.nav.tema')} intro={t('admin.tema.intro')}>
      <p className="mb-6 max-w-3xl text-sm text-ink-muted">{t('admin.tema.readonly')}</p>
      <ul aria-label={t('admin.tema.list')} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {themes.map((th) => (
          <li key={th.id} data-theme-id={th.id} className="flex flex-col rounded-[1.25rem] border border-line bg-paper p-5">
            <div aria-hidden="true" className="flex h-10 overflow-hidden rounded-lg ring-1 ring-line">
              {th.sky.map((c, i) => (
                <span key={i} className="flex-1" style={{ background: c }} />
              ))}
            </div>
            <h2 className="mt-4 text-lg font-bold">{th.name}</h2>
            <p className="font-mono text-xs text-ink-muted">{th.id}</p>
            {th.valid && <p className="mt-1 text-sm text-ink-muted">{t('admin.tema.fonts', { display: th.display, body: th.body })}</p>}
            <p className="mt-1 text-sm text-ink-muted">{t('admin.tema.used', { n: th.used })}</p>
            <p className={`mt-3 flex items-center gap-2 text-sm font-bold ${th.ok ? 'text-ok' : 'text-danger'}`}>
              <Icon name={th.ok ? 'check' : 'alert'} className="size-4 flex-none" />
              {!th.valid ? t('admin.tema.invalid') : th.ok ? t('admin.tema.pass') : t('admin.tema.fail')}
            </p>
            {th.failures.length > 0 && (
              <div className="mt-2 text-sm">
                <p>{t('admin.tema.failures')}</p>
                <ul className="mt-1 list-disc pl-5 font-mono text-xs">
                  {th.failures.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
    </AdminShell>
  );
}
