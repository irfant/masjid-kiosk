import type { Lang } from '@masjid/core';
import type { QuranIndex } from '@masjid/quran';
import { esc } from '@masjid/web';
import { t } from '../strings';
import type { LastRead } from './quran-surah';
import { heading, view } from './util';

/** Lower case, accents and everything but letters and digits dropped: "Al-Fātiḥah" and "al fatihah" match. */
const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * The 114 surahs, with a search box and, when the worshipper has read before, a card to continue from.
 * `index` is null when the Qur'an data is not installed and undefined while it is still loading.
 */
export function renderQuranList(index: QuranIndex | null | undefined, lang: Lang, lastRead: LastRead | null): HTMLElement {
  if (index === undefined) return view(heading('tabQuran', lang) + `<section class="card"><p>${t('quranLoading', lang)}</p></section>`);
  if (index === null) return view(heading('tabQuran', lang) + `<section class="card"><p>${t('quranMissing', lang)}</p></section>`);

  const rows = index.surahs.map(
    (s) =>
      `<li data-n="${esc(String(s.n))}" data-q="${esc(norm(`${s.tr} ${s.en}`))}"><a class="surah-row" href="#/quran/${esc(String(s.n))}"><span class="sn num">${esc(String(s.n))}</span>` +
      `<span class="sm"><b>${esc(s.tr)}</b><span class="num">${esc(s.en)} · ${esc(String(s.ayahs))} ${t('ayat', lang)}</span></span>` +
      `<span class="ar sa" lang="ar" dir="rtl">${esc(s.ar)}</span></a></li>`,
  );

  // The saved place counts only if the index knows the surah; an ayah beyond its end opens the surah at the top.
  const place = lastRead && index.surahs.find((s) => s.n === lastRead.n);
  const resume = place
    ? `<a class="card resume" href="#/quran/${esc(String(place.n))}${lastRead.a <= place.ayahs ? `/${esc(String(lastRead.a))}` : ''}"><span class="lbl">${t('continueReading', lang)}</span><b>${esc(place.tr)}</b><span class="num">${t('ayah', lang)} ${esc(String(Math.min(lastRead.a, place.ayahs)))}</span></a>`
    : '';

  const el = view(
    heading('tabQuran', lang) +
      resume +
      `<label class="lbl" for="surah-q">${t('quranSearch', lang)}</label><input id="surah-q" type="search" class="search" autocomplete="off" autocapitalize="off" spellcheck="false">` +
      `<p class="none card" hidden>${t('noMatches', lang)}</p><ul class="surahs">${rows.join('')}</ul>`,
  );

  const items = [...el.querySelectorAll<HTMLElement>('li[data-n]')];
  const none = el.querySelector<HTMLElement>('.none')!;
  el.querySelector('input')!.addEventListener('input', (e) => {
    const raw = (e.target as HTMLInputElement).value.trim();
    // Digits alone name a surah by its number; anything else is looked for in the names.
    const n = /^\d+$/.test(raw) ? Number(raw) : null;
    const q = norm(raw);
    let shown = 0;
    for (const li of items) {
      const hit = !raw || (n !== null ? Number(li.dataset.n) === n : !!q && li.dataset.q!.includes(q));
      li.hidden = !hit;
      if (hit) shown++;
    }
    none.hidden = shown > 0;
  });
  return el;
}
