import { dtf, type Lang } from '@masjid/core';
import { apiUrl, esc } from '@masjid/web';
import { t, type StringKey } from '../strings';

/** The page's locales for dates and weekday names. */
export const LOCALE: Record<Lang, string> = { id: 'id-ID', en: 'en-GB' };

/** A view that holds a subscription: its owner calls dispose() when it replaces the view. */
export type DisposableView = HTMLElement & { dispose?: () => void };

/** A view: one wrapper whose children are the page's cards (the wrapper keeps `main`'s grid spacing). */
export function view(html: string): HTMLElement {
  const d = document.createElement('div');
  d.className = 'view';
  d.innerHTML = html;
  return d;
}

/** A page heading with the title of the view. */
export const heading = (key: StringKey, lang: Lang): string => `<h2 class="page">${esc(t(key, lang))}</h2>`;

export const mediaUrl = (file: string): string => apiUrl(`/media/${encodeURIComponent(file)}`);

/** "2026-11-20" as "20 November 2026" (the date is already the mosque's own, so UTC noon is safe). */
export const ymdLabel = (ymd: string, lang: Lang): string =>
  dtf(LOCALE[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`));

/** 1830 s as "30:30", 5400 s as "1:30:00". */
export function durationLabel(totalS: number): string {
  const s = Math.max(0, Math.round(totalS));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
