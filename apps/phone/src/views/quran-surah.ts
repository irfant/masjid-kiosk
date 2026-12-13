import type { Lang } from '@masjid/core';
import type { QuranIndex, SurahFile } from '@masjid/quran';
import { bismillahPrefix } from '@masjid/quran/bismillah';
import { esc } from '@masjid/web';
import { reciterName } from '../reciters';
import type { Recitation } from '../recitation';
import { lt, t } from '../strings';
import { view, type DisposableView } from './util';

export type FontSize = 'm' | 'l' | 'xl';
export type TranslationPref = 'on' | 'off';
/** Arabic text size in px for each choice (the stylesheet sets the same numbers). */
export const FONT_PX: Record<FontSize, number> = { m: 28, l: 34, xl: 42 };

const FONT_KEY = 'masjid.fontSize';
const TRANSLATION_KEY = 'masjid.translation';
const LAST_READ_KEY = 'masjid.lastRead';
/** An ayah must stay in view this long before it counts as read. */
const READ_AFTER_MS = 2000;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export function getFontSize(): FontSize {
  const v = read(FONT_KEY);
  return v === 'l' || v === 'xl' ? v : 'm';
}
export const setFontSize = (v: FontSize): void => write(FONT_KEY, v);

export function getTranslation(): TranslationPref {
  return read(TRANSLATION_KEY) === 'off' ? 'off' : 'on';
}
export const setTranslation = (v: TranslationPref): void => write(TRANSLATION_KEY, v);

export type LastRead = { n: number; a: number };

/** The saved reading place, or null when there is none or it is not `{ n: 1-114, a: >=1 }`. */
export function getLastRead(): LastRead | null {
  try {
    const j = JSON.parse(read(LAST_READ_KEY) ?? 'null') as { n?: unknown; a?: unknown } | null;
    const n = j?.n;
    const a = j?.a;
    return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 114 && Number.isInteger(a) && (a as number) >= 1 ? { n: n as number, a: a as number } : null;
  } catch {
    return null;
  }
}
const setLastRead = (p: LastRead): void => write(LAST_READ_KEY, JSON.stringify(p));

export type SurahOpts = {
  lang: Lang;
  translation: TranslationPref;
  fontSize: FontSize;
  /** The reciter whose files the hub holds, or null: without one there are no play buttons. */
  reciter: string | null;
  /** Ayah to scroll to (from `#/quran/2/255`). */
  a?: number;
  recitation?: Recitation | null;
};

/** Ayah numbers in an end-of-ayah marker: U+06DD followed by Arabic-Indic digits, which the font draws as a rosette. */
const marker = (a: number): string => '۝' + String(a).replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));

const SIZES: [FontSize, 'sizeM' | 'sizeL' | 'sizeXl'][] = [
  ['m', 'sizeM'],
  ['l', 'sizeL'],
  ['xl', 'sizeXl'],
];

/** Puts `el` at the top at once; the stylesheet's smooth scrolling would still be gliding over a 286-ayah surah when the page is judged. */
function jumpTo(el: HTMLElement): void {
  const root = document.documentElement;
  const before = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  el.scrollIntoView({ block: 'start' });
  root.style.scrollBehavior = before;
}

/**
 * One surah: its ayahs right to left in Amiri Quran with the translation below, a settings sheet,
 * a play button per ayah (only when recitation is installed), and a saved reading place.
 * The Arabic is put on the page as text, exactly as the data has it.
 */
export function renderSurah(file: SurahFile, index: QuranIndex, o: SurahOpts): HTMLElement {
  const { lang, recitation } = o;
  const info = index.surahs.find((s) => s.n === file.n);
  const trCredit = index.translations.find((x) => x.id === lang) ?? index.translations[0];
  // The source puts the bismillah in front of ayah 1 of every surah but 1 (where it is the ayah) and 9. It is shown once,
  // as a heading cut from the data itself, and ayah 1 continues after it: heading + rest is the source's ayah 1 exactly.
  // If ayah 1 starts with no known spelling there is no heading and the ayah is shown whole.
  const prefix = file.n !== 1 && file.n !== 9 && file.ayahs[0] ? bismillahPrefix(file.ayahs[0].ar) : null;

  const ayahs = file.ayahs.map((y) => {
    const text = y.a === 1 && prefix ? y.ar.slice(prefix.length) : y.ar;
    const play = o.reciter
      ? `<button type="button" class="ay-play" data-play="${esc(String(y.a))}" aria-pressed="false" aria-label="${esc(`${t('playAyah', lang)} ${y.a}`)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></button>`
      : '';
    return `<article class="ayah" data-a="${esc(String(y.a))}"><div class="ay-bar"><span class="ay-no num">${esc(`${file.n}:${y.a}`)}</span>${play}</div><p class="ar" lang="ar" dir="rtl"><span class="t">${esc(text)}</span> <span class="end" aria-hidden="true">${marker(y.a)}</span></p><p class="tr">${esc(lt({ id: y.id, en: y.en }, lang))}</p></article>`;
  });

  const seg = (items: string) => `<div class="seg">${items}</div>`;
  const sizeBtns = SIZES.map(([k, label]) => `<button type="button" data-font="${k}" aria-pressed="${o.fontSize === k}">${t(label, lang)}</button>`).join('');
  const trBtns = (['on', 'off'] as const).map((k) => `<button type="button" data-translation="${k}" aria-pressed="${o.translation === k}">${t(k === 'on' ? 'show' : 'hide', lang)}</button>`).join('');
  const meta = info ? `${String(info.ayahs)} ${t('ayat', lang)} · ${t(info.type === 'Meccan' ? 'meccan' : 'medinan', lang)}` : '';
  const credits = [
    trCredit ? `<p>${t('translation', lang)}: ${esc(trCredit.name)}<br>${esc(trCredit.credit.title)}</p>` : '',
    o.reciter ? `<p>${t('reciter', lang)}: ${esc(reciterName(o.reciter))}</p>` : '',
  ].join('');

  const el = view(
    `<section class="card surah-head"><a class="more" href="#/quran">${t('allSurahs', lang)}</a>` +
      `<h2 class="page">${esc(String(file.n))}. ${esc(info?.tr ?? '')} <span class="ar" lang="ar" dir="rtl">${esc(info?.ar ?? '')}</span></h2>` +
      `<p class="num">${esc(meta)}</p>` +
      `<button type="button" class="btn set-btn" aria-expanded="false" aria-controls="reader-sheet">${t('settings', lang)}</button>` +
      `<div class="sheet" id="reader-sheet" hidden><div role="group" aria-label="${esc(t('textSize', lang))}"><h3>${t('textSize', lang)}</h3>${seg(sizeBtns)}</div>` +
      `<div role="group" aria-label="${esc(t('translation', lang))}"><h3>${t('translation', lang)}</h3>${seg(trBtns)}</div></div></section>` +
      `<section class="reader fs-${o.fontSize}${o.translation === 'off' ? ' no-tr' : ''}">${prefix ? `<p class="bismillah ar" lang="ar" dir="rtl">${esc(prefix)}</p>` : ''}${ayahs.join('')}</section>` +
      `<section class="card credits">${credits}</section>`,
  ) as DisposableView;

  const reader = el.querySelector<HTMLElement>('.reader')!;
  const head = el.querySelector<HTMLElement>('.bismillah');
  const ayahEl = (a: number) => el.querySelector<HTMLElement>(`.ayah[data-a="${a}"]`);

  // --- settings ---
  const open = el.querySelector<HTMLButtonElement>('.set-btn')!;
  const sheet = el.querySelector<HTMLElement>('.sheet')!;
  const press = (sel: string, attr: string, value: string) => {
    for (const b of el.querySelectorAll<HTMLElement>(sel)) b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value));
  };
  el.addEventListener('click', (e) => {
    const target = (e.target as Element).closest<HTMLElement>('button');
    if (!target) return;
    if (target === open) {
      sheet.hidden = !sheet.hidden;
      open.setAttribute('aria-expanded', String(!sheet.hidden));
    } else if (target.dataset.font) {
      const size = target.dataset.font as FontSize;
      setFontSize(size);
      reader.className = `reader fs-${size}${reader.classList.contains('no-tr') ? ' no-tr' : ''}`;
      press('[data-font]', 'data-font', size);
    } else if (target.dataset.translation) {
      const v = target.dataset.translation as TranslationPref;
      setTranslation(v);
      reader.classList.toggle('no-tr', v === 'off');
      press('[data-translation]', 'data-translation', v);
    } else if (target.dataset.play && recitation) {
      recitation.toggle(file.n, Number(target.dataset.play));
    }
  });

  // --- recitation highlight ---
  let off: (() => void) | undefined;
  if (recitation) {
    let shown: number | null = null;
    const paint = () => {
      const cur = recitation.current();
      const at = cur && cur.n === file.n ? cur.a : null;
      // a = 0 is the bismillah in front of ayah 1: its heading is the highlighted item
      if (at === 0) head?.setAttribute('aria-current', 'true');
      else head?.removeAttribute('aria-current');
      for (const art of el.querySelectorAll<HTMLElement>('.ayah')) {
        const a = Number(art.dataset.a);
        if (a === at) art.setAttribute('aria-current', 'true');
        else art.removeAttribute('aria-current');
        art.querySelector('.ay-play')?.setAttribute('aria-pressed', String(a === at && recitation.playing()));
      }
      if (at !== null && at !== shown) (at === 0 ? head : ayahEl(at))?.scrollIntoView({ block: 'center' });
      shown = at;
    };
    off = recitation.onChange(paint);
    // A view built while a recitation is going (after a language switch) shows where it is, without jumping.
    const cur = recitation.current();
    if (cur && cur.n === file.n) {
      shown = cur.a;
      paint();
    }
  }

  // --- reading place ---
  let io: IntersectionObserver | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (typeof IntersectionObserver !== 'undefined') {
    const inView = new Set<number>();
    io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          const a = Number((en.target as HTMLElement).dataset.a);
          if (en.isIntersecting) inView.add(a);
          else inView.delete(a);
        }
        // The ayah that stays put for 2 s is the one being read; of several in the band, the top-most.
        clearTimeout(timer);
        if (inView.size) timer = setTimeout(() => setLastRead({ n: file.n, a: Math.min(...inView) }), READ_AFTER_MS);
      },
      // A band from just under the top edge to 60% down: an ayah jumped to (it lands 12 px from the top, even a short one)
      // is in it, the ayah above it (ending at the top edge) is not, and a long ayah counts while its text is where the eye is.
      { rootMargin: '-6px 0px -40% 0px' },
    );
    for (const art of el.querySelectorAll('.ayah')) io.observe(art);
  }

  // --- scroll to the routed ayah, once the element is on the page (and again if the font arrives late and moves it) ---
  if (o.a !== undefined && ayahEl(o.a)) {
    const a = o.a;
    queueMicrotask(() => {
      const target = ayahEl(a);
      if (!target) return;
      jumpTo(target);
      if (document.fonts?.status === 'loading') {
        const y = scrollY;
        void document.fonts.ready.then(() => {
          if (target.isConnected && scrollY === y) jumpTo(target);
        });
      }
    });
  }

  el.dispose = () => {
    off?.();
    io?.disconnect();
    clearTimeout(timer);
  };
  return el;
}
