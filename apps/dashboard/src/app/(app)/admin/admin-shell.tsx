import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/form-bits';
import { Icon } from '@/components/icons';
import type { T } from '@/i18n';

/** The frame of an Admin Platform sub-page: header and a way back. */
export function AdminShell({ t, title, intro, children }: { t: T; title: string; intro: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <Link href="/admin" className="link mb-4 inline-flex items-center gap-2 text-sm">
        <Icon name="arrow" className="size-4 rotate-180" />
        {t('admin.back')}
      </Link>
      <PageHeader eyebrow={t('nav.admin')} title={title} intro={intro} />
      {children}
    </div>
  );
}
