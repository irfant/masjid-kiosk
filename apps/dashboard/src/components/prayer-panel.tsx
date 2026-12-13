'use client';

import { useEffect, useState } from 'react';
import { getT, type Lang, type T } from '@/i18n';
import { formatTime } from '@/lib/format';
import { findNext, type DayTimes } from '@/lib/next-prayer';
import type { PrayerKey } from '@masjid/core';
import { StarPattern } from './star';

type Props = {
  lang: Lang;
  tz: string;
  tzLabel: string;
  today: DayTimes;
  tomorrow: DayTimes;
  /** Server time at render, so the first client render matches the HTML. */
  initialNow: number;
  dateLine: string;
  hijriLine: string;
};

function prayerName(t: T, key: PrayerKey, friday: boolean): string {
  return key === 'dzuhur' && friday ? t('prayer.jumat') : t(`prayer.${key}`);
}

function until(t: T, ms: number): string {
  const total = Math.max(0, Math.round(ms / 60_000));
  if (total === 0) return t('prayer.now');
  const h = Math.floor(total / 60);
  const m = total % 60;
  return t('prayer.in', { time: h > 0 ? t('prayer.hoursMinutes', { h, m }) : t('prayer.minutes', { m }) });
}

/**
 * Today's six times in the TV's manner: a deep-indigo panel, the next prayer named large with a
 * turmeric chip, and the six times below with the next one in turmeric. Re-evaluates each 30 s.
 */
export function PrayerPanel({ lang, tz, tzLabel, today, tomorrow, initialNow, dateLine, hijriLine }: Props) {
  const t = getT(lang);
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const next = findNext(today, tomorrow, now);
  const nextName = next ? prayerName(t, next.key, next.friday) : '';

  return (
    <section aria-labelledby="prayer-title" className="on-dark relative isolate overflow-hidden rounded-[1.75rem] bg-indigo-deep text-on-dark">
      <StarPattern size={132} opacity={0.07} className="-z-10 text-on-dark" />
      <div aria-hidden="true" className="absolute -top-32 -right-20 -z-10 size-96 rounded-full bg-indigo opacity-80 blur-3xl" />

      <div className="grid gap-6 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:p-10">
        <div className="min-w-0">
          <h2 id="prayer-title" className="eyebrow font-sans text-on-dark-muted">
            {t('prayer.title')}
          </h2>
          {next && (
            <div className="mt-4">
              <span className="inline-flex items-center rounded-full bg-turmeric px-3.5 py-1 text-sm font-bold text-indigo-deep">{t('prayer.next')}</span>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="font-display text-5xl leading-none font-extrabold tracking-tight sm:text-6xl">{nextName}</span>
                <span className="num text-4xl font-bold sm:text-5xl">{formatTime(next.adhan, tz)}</span>
                {next.tomorrow && <span className="text-lg text-on-dark-muted">{t('prayer.tomorrow')}</span>}
              </p>
              <p className="mt-2 text-lg text-on-dark-muted" aria-live="polite">
                {until(t, next.adhan - now)}
              </p>
            </div>
          )}
        </div>
        <div className="text-sm text-on-dark-muted lg:text-right">
          <p className="font-semibold text-on-dark">{dateLine}</p>
          <p>{hijriLine}</p>
          <p className="mt-1">
            {t('prayer.method')} · {tzLabel}
          </p>
        </div>
      </div>

      <ul aria-label={t('prayer.listLabel')} className="grid grid-cols-3 gap-px border-t border-white/10 bg-white/10 sm:grid-cols-6">
        {today.rows.map((r) => {
          const isNext = !!next && !next.tomorrow && next.key === r.key;
          return (
            <li key={r.key} className={`relative flex min-w-0 flex-col gap-1 px-4 py-4 sm:px-5 sm:py-5 ${isNext ? 'bg-turmeric text-indigo-deep' : 'bg-indigo-deep'}`}>
              <span className="flex items-center justify-between gap-2">
                <span className={`truncate text-sm font-semibold ${isNext ? '' : 'text-on-dark-muted'}`}>{prayerName(t, r.key, today.isFriday)}</span>
                {isNext && <span className="hidden rounded-full bg-indigo-deep px-2 py-0.5 text-[0.6875rem] font-bold text-turmeric xl:inline">{t('prayer.nextChip')}</span>}
                {isNext && <span className="sr-only xl:hidden">{t('prayer.nextChip')}</span>}
              </span>
              <span className="num text-[1.75rem] leading-none font-bold sm:text-3xl">{formatTime(r.adhan, tz)}</span>
              <span className={`text-xs ${isNext ? 'font-medium' : 'text-on-dark-muted'}`}>
                {r.iqamah !== null ? t('prayer.iqamah', { time: formatTime(r.iqamah, tz) }) : ' '}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
