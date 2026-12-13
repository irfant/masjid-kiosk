'use client';

import { hijriDate } from '@masjid/core';
import { useEffect, useMemo, useState } from 'react';
import { getT, type Lang, type T } from '@/i18n';
import { buildPreview, type PreviewDay } from '@/lib/prayer-preview';
import { prayerInput, type MosqueForPrayer } from '@/lib/prayer-times';

type Props = {
  lang: Lang;
  mosque: MosqueForPrayer;
  /** The settings as currently edited, in the shape of the stored rows, or null when the form has errors. */
  settings: { prayer: unknown; iqamah: unknown; jumuah: unknown } | null;
  hijriOffset: -1 | 0 | 1;
  /** Server time at render, so the first client render matches the HTML. */
  initialNow: number;
};


/**
 * Today's and tomorrow's adhan and iqamah, computed in the browser with @masjid/core as the form
 * changes: the same calculation as the server and the TV, so what you see here is what screens show.
 */
export function PrayerPreview({ lang, mosque, settings, hijriOffset, initialNow }: Props) {
  const t = getT(lang);
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const days = useMemo(() => {
    const input = settings ? prayerInput(mosque, settings) : null;
    return input ? buildPreview(input, new Date(now)) : null;
  }, [mosque, settings, now]);

  return (
    <section aria-labelledby="preview-title" className="on-dark relative isolate overflow-hidden rounded-[1.25rem] bg-indigo-deep p-5 text-on-dark sm:p-6">
      <h2 id="preview-title" className="text-xl font-bold">
        {t('preview.title')}
      </h2>
      <p className="mt-1 text-sm text-on-dark-muted">{t('preview.intro')}</p>
      {days ? (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[19rem] border-collapse text-left">
              <caption className="sr-only">{t('preview.caption')}</caption>
              <thead>
                <tr className="text-xs text-on-dark-muted">
                  <th rowSpan={2} scope="col" className="pr-2 pb-1 align-bottom font-semibold">
                    {t('preview.prayer')}
                  </th>
                  <th colSpan={2} scope="colgroup" className="border-b border-white/20 pb-1 text-center font-bold tracking-wide uppercase">
                    {t('preview.today')}
                  </th>
                  <th colSpan={2} scope="colgroup" className="border-b border-white/20 pb-1 text-center font-bold tracking-wide uppercase">
                    {t('preview.tomorrow')}
                  </th>
                </tr>
                <tr className="text-xs text-on-dark-muted">
                  <th scope="col" className="pt-1 pb-1.5 text-center font-semibold">{t('preview.adhan')}</th>
                  <th scope="col" className="pt-1 pb-1.5 text-center font-semibold">{t('preview.iqamah')}</th>
                  <th scope="col" className="pt-1 pb-1.5 text-center font-semibold">{t('preview.adhan')}</th>
                  <th scope="col" className="pt-1 pb-1.5 text-center font-semibold">{t('preview.iqamah')}</th>
                </tr>
              </thead>
              <tbody>
                {days.today.rows.map((row, i) => (
                  <PreviewRow key={row.key} t={t} today={days.today} tomorrow={days.tomorrow} index={i} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-on-dark-muted">{t('preview.hijri', { date: hijriDate(new Date(now), mosque.timezone, hijriOffset, lang).label })}</p>
        </>
      ) : (
        <p role="status" className="mt-4 rounded-xl bg-white/10 px-4 py-3 text-on-dark">
          {t('preview.invalid')}
        </p>
      )}
    </section>
  );
}

function PreviewRow({ t, today, tomorrow, index }: { t: T; today: PreviewDay; tomorrow: PreviewDay; index: number }) {
  const a = today.rows[index]!;
  const b = tomorrow.rows[index]!;
  const cell = 'num py-2 text-center text-base font-bold sm:text-lg';
  return (
    <tr className="border-t border-white/10" data-prayer={a.key}>
      <th scope="row" className="py-2 pr-2 text-sm font-semibold">
        {t(`prayer.${a.key}`)}
      </th>
      <td className={cell}>{a.adhan}</td>
      <td className={`${cell} text-turmeric`}>
        {a.iqamah ?? '–'}
        <JumuahTag show={a.key === 'dzuhur' && today.isFriday} t={t} />
      </td>
      <td className={cell}>{b.adhan}</td>
      <td className={`${cell} text-turmeric`}>
        {b.iqamah ?? '–'}
        <JumuahTag show={b.key === 'dzuhur' && tomorrow.isFriday} t={t} />
      </td>
    </tr>
  );
}

/** Marks the Dzuhur iqamah of a Friday: that time is the Jumu'ah time, not the Dzuhur one. */
function JumuahTag({ show, t }: { show: boolean; t: T }) {
  if (!show) return null;
  return <span className="block font-sans text-[0.65rem] leading-tight font-bold tracking-wide text-on-dark-muted uppercase">{t('prayer.jumat')}</span>;
}
