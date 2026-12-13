import { hijriDate } from '@masjid/core';
import { parsePublishError } from '@masjid/cloud';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '@/components/icons';
import { PrayerPanel } from '@/components/prayer-panel';
import { TvPreview } from '@/components/tv-preview';
import { getServerT } from '@/i18n/server';
import type { Lang, T } from '@/i18n';
import { requireMember } from '@/lib/access';
import { previewScreenKey } from '@/lib/content/data';
import { formatDate, formatDateTime, tzLabel } from '@/lib/format';
import { isOnline, loadOverview, type Overview } from '@/lib/overview';
import { prayerInput, todayAndTomorrow } from '@/lib/prayer-times';
import { SECTIONS } from '@/lib/sections';

type Params = { params: Promise<{ mosqueId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerT();
  return { title: t('nav.overview') };
}

const QUICK = SECTIONS.filter((s) => s.slug !== 'layar' && s.slug !== 'anggota');

export default async function OverviewPage({ params }: Params) {
  const { mosqueId } = await params;
  await requireMember(mosqueId);
  const [{ lang, t }, data] = await Promise.all([getServerT(), loadOverview(mosqueId)]);
  if (!data) notFound();
  const { mosque } = data;
  const tz = mosque.timezone;
  const now = new Date();
  const input = prayerInput(mosque, data.settings);
  const days = input ? todayAndTomorrow(input, now) : null;
  const hijriOffset = input?.prayer.hijriOffset ?? 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-16 sm:px-8 lg:px-12 lg:pt-10">
      <header className="mb-6 lg:mb-8">
        <p className="eyebrow text-soga">{t('nav.overview')}</p>
        <h1 className="mt-2 text-[2.25rem] leading-[1.05] font-extrabold text-balance sm:text-5xl">{mosque.name}</h1>
        {mosque.place && <p className="mt-2 text-ink-muted">{mosque.place}</p>}
      </header>

      {days ? (
        <PrayerPanel
          lang={lang}
          tz={tz}
          tzLabel={tzLabel(tz)}
          today={days.today}
          tomorrow={days.tomorrow}
          initialNow={now.getTime()}
          dateLine={formatDate(now, tz, lang)}
          hijriLine={hijriDate(now, tz, hijriOffset, lang).label}
        />
      ) : (
        <p role="status" className="rounded-2xl bg-danger-wash px-5 py-4 font-medium text-danger">
          {t('prayer.invalid')}{' '}
          <Link className="link text-danger" href={`/m/${mosqueId}/jadwal`}>
            {t('nav.jadwal')}
          </Link>
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <PublishStatus data={data} lang={lang} t={t} />
        <Screens data={data} lang={lang} t={t} now={now} mosqueId={mosqueId} />
      </div>

      <section aria-labelledby="preview-title" className="mt-6 rounded-[1.25rem] border border-line bg-paper p-5 sm:p-6 lg:mt-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id="preview-title" className="text-xl font-bold">
            {t('tv.title')}
          </h2>
          <a href={`/preview/${mosqueId}/m/`} target="_blank" rel="noopener" data-slot="phone-preview-link" className="link inline-flex items-center gap-1.5 text-sm">
            {t('tv.phoneOpen')}
            <Icon name="arrow" className="size-4" />
          </a>
        </div>
        <div className="mt-4">
          <TvPreview mosqueId={mosqueId} screenKey={previewScreenKey(data.screens)} name={mosque.name} t={t} />
        </div>
      </section>

      <section aria-labelledby="quick-title" className="mt-10 lg:mt-12">
        <h2 id="quick-title" className="text-2xl font-bold">
          {t('quick.title')}
        </h2>
        <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] border-t border-line sm:grid-cols-2 lg:grid-cols-3">
          {QUICK.map((s) => (
            <li key={s.slug} className="border-b border-line sm:odd:border-r lg:odd:border-r-0 lg:[&:not(:nth-child(3n))]:border-r">
              <Link href={`/m/${mosqueId}/${s.slug}`} className="group flex items-center gap-4 rounded-none px-2 py-4 transition-colors hover:bg-paper sm:px-4">
                <span className="grid size-10 flex-none place-items-center rounded-xl bg-indigo text-chalk transition-colors group-hover:bg-turmeric group-hover:text-indigo-deep">
                  <Icon name={s.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{t(`nav.${s.slug}`)}</span>
                  <span className="block truncate text-sm text-ink-muted">{t(`desc.${s.slug}`)}</span>
                </span>
                <Icon name="arrow" className="size-4 flex-none text-ink-muted transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Card({ id, title, children, footer }: { id: string; title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col rounded-[1.25rem] border border-line bg-paper">
      <h2 id={id} className="px-5 pt-5 text-xl font-bold sm:px-6 sm:pt-6">
        {title}
      </h2>
      <div className="flex-1 px-5 pt-3 pb-5 sm:px-6 sm:pb-6">{children}</div>
      {footer && <div className="border-t border-line px-5 py-3.5 text-sm sm:px-6">{footer}</div>}
    </section>
  );
}

function PublishStatus({ data, lang, t }: { data: Overview; lang: Lang; t: T }) {
  const { version, published_at, last_error } = data.publish;
  const issues = parsePublishError(last_error);
  const tz = data.mosque.timezone;
  return (
    <Card id="publish-title" title={t('publish.title')}>
      {version > 0 ? (
        <div>
          <p className="num text-4xl font-bold">{t('publish.version', { version })}</p>
          {published_at && <p className="mt-1 text-ink-muted">{t('publish.sentAt', { when: formatDateTime(new Date(published_at), tz, lang) })}</p>}
        </div>
      ) : (
        <div>
          <p className="font-semibold">{t('publish.never')}</p>
          <p className="mt-1 text-ink-muted">{t('publish.neverHint')}</p>
        </div>
      )}
      {issues.length > 0 ? (
        <div role="status" className="mt-4 rounded-xl bg-danger-wash px-4 py-3 text-danger">
          <p className="flex items-start gap-2 font-semibold">
            <Icon name="alert" className="mt-0.5 size-5 flex-none" />
            {t('publish.failed')}
          </p>
          <ul className="mt-2 grid list-disc gap-1 pl-12 text-sm">
            {issues.map((i, n) => (
              <li key={n}>{i.message[lang]}</li>
            ))}
          </ul>
        </div>
      ) : version > 0 ? (
        <p className="mt-4 flex items-center gap-2 text-sm font-medium text-ok">
          <Icon name="check" className="size-4" />
          {t('publish.ok')}
        </p>
      ) : null}
    </Card>
  );
}

function Pill({ online, t }: { online: boolean; t: T }) {
  return (
    <span className={`inline-flex flex-none items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${online ? 'bg-ok-wash text-ok' : 'bg-chalk text-ink-muted ring-1 ring-line ring-inset'}`}>
      <span aria-hidden="true" className={`size-2 rounded-full ${online ? 'bg-ok' : 'bg-line-strong'}`} />
      {online ? t('screens.online') : t('screens.offline')}
    </span>
  );
}

function Screens({ data, lang, t, now, mosqueId }: { data: Overview; lang: Lang; t: T; now: Date; mosqueId: string }) {
  const tz = data.mosque.timezone;
  const groups = [
    ...data.screens.map((s) => ({
      key: s.id,
      name: (lang === 'en' && s.name_en) || s.name_id,
      code: s.key,
      devices: data.devices.filter((d) => d.screen_id === s.id),
    })),
  ];
  const unassigned = data.devices.filter((d) => !d.screen_id || !data.screens.some((s) => s.id === d.screen_id));
  if (unassigned.length) groups.push({ key: 'none', name: t('screens.unassigned'), code: '', devices: unassigned });

  return (
    <Card
      id="screens-title"
      title={t('screens.title')}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-ink-muted">{t('screens.onlineRule')}</span>
          <Link href={`/m/${mosqueId}/layar`} className="link">
            {t('screens.manage')}
          </Link>
        </div>
      }
    >
      {groups.length === 0 ? (
        <p className="text-ink-muted">{t('screens.none')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {groups.map((g) => (
            <li key={g.key} className="py-3 first:pt-1 last:pb-0">
              <p className="flex items-baseline gap-2">
                <span className="font-semibold">{g.name}</span>
                {g.code && <span className="font-mono text-xs text-ink-muted">{g.code}</span>}
              </p>
              {g.devices.length === 0 ? (
                <p className="mt-1 text-sm text-ink-muted">{t('screens.noDevice')}</p>
              ) : (
                <ul className="mt-2 grid gap-2">
                  {g.devices.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <Pill online={isOnline(d, now)} t={t} />
                      <span className="font-medium">{d.name || t(d.role === 'hub' ? 'screens.hub' : 'screens.player')}</span>
                      <span className="text-ink-muted">
                        {d.last_heartbeat_at
                          ? t('screens.lastSeen', { when: formatDateTime(new Date(d.last_heartbeat_at), tz, lang) })
                          : t('screens.neverSeen')}
                        {d.last_version !== null && ` · ${t('screens.showing', { version: d.last_version })}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
