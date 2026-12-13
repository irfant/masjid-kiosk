import { notFound } from 'next/navigation';
import { ContentSection } from '@/components/content-table';
import { ListLimitNote } from '@/components/list-limit';
import { PageHeader } from '@/components/form-bits';
import { getServerT } from '@/i18n/server';
import { requireMember } from '@/lib/access';
import { listContent, listPlatformQuotes, listScreens } from '@/lib/content/data';
import { orderContent } from '@/lib/content/order';
import type { ContentTable } from '@/lib/content/schema';
import { visibilityMap } from '@/lib/content/visibility';
import { LIST_STEP } from '@/lib/paging';
import { loadMosque } from '@/lib/settings-data';

const NAV = { sermons: 'nav.khutbah', classes: 'nav.kajian', events: 'nav.agenda', announcements: 'nav.pengumuman', quotes: 'nav.kutipan' } as const;
const PATH = { sermons: 'khutbah', classes: 'kajian', events: 'agenda', announcements: 'pengumuman', quotes: 'kutipan' } as const;

/** The page of one content table: header, then the list with its add/edit/delete. Any member may edit. */
export async function ContentPage({ table, mosqueId, limit = LIST_STEP }: { table: ContentTable; mosqueId: string; limit?: number }) {
  await requireMember(mosqueId); // editors may write content; RLS enforces it too
  const now = new Date();
  const [{ lang, t }, mosque, screens, rows, platform] = await Promise.all([
    getServerT(),
    loadMosque(mosqueId),
    listScreens(mosqueId),
    listContent(table, mosqueId, limit),
    table === 'quotes' ? listPlatformQuotes(mosqueId) : Promise.resolve(undefined),
  ]);
  if (!mosque) notFound();
  const ordered = orderContent(table, rows.rows, { now, tz: mosque.timezone });
  const vis = Object.fromEntries(visibilityMap(table, ordered, { now, tz: mosque.timezone }));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 sm:px-8 lg:px-12 lg:pt-10">
      <PageHeader eyebrow={mosque.name} title={t(NAV[table])} intro={t(`content.intro.${table}`)} />
      <ContentSection table={table} lang={lang} mosqueId={mosqueId} tz={mosque.timezone} screens={screens} rows={ordered} vis={vis} platform={platform} />
      <ListLimitNote t={t} shown={limit} more={rows.more} basePath={`/m/${mosqueId}/${PATH[table]}`} />
    </div>
  );
}
