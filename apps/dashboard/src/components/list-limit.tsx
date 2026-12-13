import Link from 'next/link';
import type { T } from '@/i18n';
import { nextLimit } from '@/lib/paging';

/**
 * Below a bounded list: says that only the newest `shown` are listed and, while the limit can
 * grow, links to a longer list (`?n=`). Nothing when the whole list is shown.
 */
export function ListLimitNote({ t, shown, more, basePath }: { t: T; shown: number; more: boolean; basePath: string }) {
  if (!more) return null;
  const next = nextLimit(shown);
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-muted">
      <span>{t('list.showingNewest', { n: shown })}</span>
      {next !== null ? (
        <Link href={`${basePath}?n=${next}`} scroll={false} className="inline-flex min-h-11 items-center font-semibold text-indigo underline underline-offset-4">
          {t('list.showMore')}
        </Link>
      ) : (
        <span>{t('list.atMost')}</span>
      )}
    </p>
  );
}
