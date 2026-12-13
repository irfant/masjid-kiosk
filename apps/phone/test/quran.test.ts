// @vitest-environment happy-dom
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderQuranList } from '../src/views/quran-list';
import { BISMILLAH_SPELLINGS } from '@masjid/quran/bismillah';
import { FONT_PX, getFontSize, getLastRead, getTranslation, renderSurah } from '../src/views/quran-surah';
import { stubStorages } from './memory-storage';
import { ayahAr, quranIndex, surahFile } from './quran-fixture';

const opts = { lang: 'id', translation: 'on', fontSize: 'm', reciter: null } as const;
const CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/styles.css'), 'utf8');

beforeEach(() => {
  stubStorages();
  document.head.innerHTML = '<meta name="masjid-api-base" content="">';
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('quran list', () => {
  it('reader shows "not installed" when the index is missing', () => {
    for (const lang of ['id', 'en'] as const) {
      const el = renderQuranList(null, lang, null);
      expect(el.textContent).toContain(lang === 'id' ? "Al-Qur'an belum terpasang" : "The Qur'an is not installed");
      expect(el.querySelector('input')).toBeNull();
      expect(el.querySelector('li')).toBeNull();
    }
    expect(renderQuranList(undefined, 'id', null).textContent).toContain('Memuat');
  });

  it('lists 114 surahs from index', () => {
    const el = renderQuranList(quranIndex, 'id', null);
    const rows = [...el.querySelectorAll('li')];
    expect(rows).toHaveLength(114);
    const first = rows[0]!;
    expect(first.querySelector('a')!.getAttribute('href')).toBe('#/quran/1');
    expect(first.textContent).toContain('1');
    expect(first.textContent).toContain('Al-Fatihah');
    expect(first.textContent).toContain('ar-name-1');
    expect(first.textContent).toContain('3 ayat');
    expect(first.querySelector('[lang="ar"]')).not.toBeNull();
    expect(renderQuranList(quranIndex, 'en', null).querySelector('li')!.textContent).toContain('3 verses');
    expect(el.querySelector('.card[aria-label], .resume')).toBeNull(); // no last-read card
  });

  it('search filters by number, transliteration or English name', () => {
    const el = renderQuranList(quranIndex, 'id', null);
    document.body.append(el);
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(input.getAttribute('aria-label') || el.querySelector(`label[for="${input.id}"]`)).toBeTruthy();
    const shown = () => [...el.querySelectorAll<HTMLElement>('li:not([hidden])')].map((li) => li.querySelector('a')!.getAttribute('href'));
    const type = (v: string) => {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    type('112');
    expect(shown()).toEqual(['#/quran/112']);
    type('al fatihah'); // spacing, hyphen and case do not matter
    expect(shown()).toEqual(['#/quran/1']);
    type('SINCER');
    expect(shown()).toEqual(['#/quran/112']);
    type('surah-11');
    expect(shown()).toEqual(['#/quran/11', ...Array.from({ length: 5 }, (_, i) => `#/quran/${110 + i}`).filter((h) => h !== '#/quran/112')].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
    type('zzz');
    expect(shown()).toEqual([]);
    expect(el.querySelector('.none')!.hasAttribute('hidden')).toBe(false);
    type('');
    expect(shown()).toHaveLength(114);
    expect(el.querySelector('.none')!.hasAttribute('hidden')).toBe(true);
  });

  it('continue reading card follows masjid.lastRead', () => {
    const el = renderQuranList(quranIndex, 'id', { n: 2, a: 3 });
    const card = el.querySelector<HTMLAnchorElement>('a.resume')!;
    expect(card.getAttribute('href')).toBe('#/quran/2/3');
    expect(card.textContent).toContain('Lanjutkan membaca');
    expect(card.textContent).toContain('Surah-2');
    expect(card.textContent).toContain('3');
    expect(renderQuranList(quranIndex, 'en', { n: 2, a: 3 }).querySelector('a.resume')!.textContent).toContain('Continue reading');
    // a position the index does not know about is ignored
    expect(renderQuranList(quranIndex, 'id', { n: 200, a: 1 }).querySelector('a.resume')).toBeNull();
    expect(renderQuranList(quranIndex, 'id', { n: 2, a: 99 }).querySelector('a.resume')!.getAttribute('href')).toBe('#/quran/2');
  });

  it('reads lastRead defensively', () => {
    expect(getLastRead()).toBeNull();
    localStorage.setItem('masjid.lastRead', '{"n":5,"a":7}');
    expect(getLastRead()).toEqual({ n: 5, a: 7 });
    for (const bad of ['{"n":0,"a":1}', '{"n":115,"a":1}', '{"n":"2","a":1}', '[]', 'nope', '{"n":2}']) {
      localStorage.setItem('masjid.lastRead', bad);
      expect(getLastRead(), bad).toBeNull();
    }
  });
});

describe('quran surah', () => {
  it('bismillah heading except surah 1 and 9', () => {
    for (const n of [1, 9]) expect(renderSurah(surahFile(n), quranIndex, opts).querySelector('.bismillah'), `surah ${n}`).toBeNull();
    for (const n of [2, 112, 114]) {
      const el = renderSurah(surahFile(n), quranIndex, opts);
      expect(el.querySelectorAll('.bismillah'), `surah ${n}`).toHaveLength(1);
      // The heading and what follows it are the source's ayah 1, unchanged: nothing is said twice.
      const head = el.querySelector('.bismillah')!.textContent!;
      const first = el.querySelector('.ayah[data-a="1"] .t')!.textContent!;
      expect(head + first).toBe(ayahAr(n, 1));
    }
    // Surah 1 keeps the bismillah as its own first ayah, in full.
    expect(renderSurah(surahFile(1), quranIndex, opts).querySelector('.ayah[data-a="1"] .t')!.textContent).toBe(ayahAr(1, 1));
    // Surah 9 has none.
    expect(renderSurah(surahFile(9), quranIndex, opts).querySelector('.ayah[data-a="1"] .t')!.textContent).toBe('ar-9-1');
  });

  it('renders the arabic exactly as given, right to left, with an end marker and the translation below', () => {
    const file = surahFile(3);
    file.ayahs[1]!.ar = '  spaced  text ٰ  '; // no trimming, no normalising
    const el = renderSurah(file, quranIndex, opts);
    const ayahs = [...el.querySelectorAll('.ayah')];
    expect(ayahs).toHaveLength(3);
    const t = ayahs[1]!.querySelector('.t')!;
    expect(t.textContent).toBe('  spaced  text ٰ  ');
    expect(t.closest('[dir="rtl"]')).not.toBeNull();
    expect(t.closest('[lang="ar"]')).not.toBeNull();
    expect(ayahs[1]!.querySelector('.end')!.textContent).toContain('٢'); // ayah 2 in Arabic-Indic digits
    expect(ayahs[1]!.querySelector('.tr')!.textContent).toBe('id-3-2');
    expect(renderSurah(file, quranIndex, { ...opts, lang: 'en' }).querySelectorAll('.tr')[1]!.textContent).toBe('en-3-2');
    // markup in the data is text, never elements
    file.ayahs[0]!.id = '<img src=x onerror=alert(1)>';
    expect(renderSurah(file, quranIndex, opts).querySelector('.ayah img')).toBeNull();
  });

  it('shows the translation and reciter credits, and nothing from the mosque', () => {
    const el = renderSurah(surahFile(3), quranIndex, { ...opts, reciter: 'Test_64kbps' });
    const credits = el.querySelector('.credits')!.textContent!;
    expect(credits).toContain('Terjemahan Uji');
    expect(credits).toContain('Penerjemah Uji');
    expect(credits).toContain('Test_64kbps');
    expect(renderSurah(surahFile(3), quranIndex, { ...opts, lang: 'en' }).querySelector('.credits')!.textContent).toContain('Test Translator');
    expect(renderSurah(surahFile(3), quranIndex, opts).querySelector('.credits')!.textContent).not.toContain('Qari');
    expect(el.querySelector('.ann, .sermon, .agenda, .verse')).toBeNull();
  });

  it('translation toggle and font size persist', () => {
    const el = renderSurah(surahFile(2), quranIndex, opts);
    document.body.append(el);
    const reader = el.querySelector<HTMLElement>('.reader')!;
    expect(reader.classList.contains('fs-m')).toBe(true);
    expect(reader.classList.contains('no-tr')).toBe(false);

    for (const [size, key] of [['l', 'fs-l'], ['xl', 'fs-xl'], ['m', 'fs-m']] as const) {
      el.querySelector<HTMLButtonElement>(`[data-font="${size}"]`)!.click();
      expect(localStorage.getItem('masjid.fontSize')).toBe(size);
      expect(reader.className).toContain(key);
      expect(el.querySelector(`[data-font="${size}"]`)!.getAttribute('aria-pressed')).toBe('true');
    }
    el.querySelector<HTMLButtonElement>('[data-translation="off"]')!.click();
    expect(localStorage.getItem('masjid.translation')).toBe('off');
    expect(reader.classList.contains('no-tr')).toBe(true);
    el.querySelector<HTMLButtonElement>('[data-translation="on"]')!.click();
    expect(localStorage.getItem('masjid.translation')).toBe('on');
    expect(reader.classList.contains('no-tr')).toBe(false);

    // the next visit starts from what was chosen
    el.querySelector<HTMLButtonElement>('[data-font="xl"]')!.click();
    el.querySelector<HTMLButtonElement>('[data-translation="off"]')!.click();
    expect(getFontSize()).toBe('xl');
    expect(getTranslation()).toBe('off');
    const again = renderSurah(surahFile(2), quranIndex, { ...opts, fontSize: getFontSize(), translation: getTranslation() });
    expect(again.querySelector('.reader')!.className).toMatch(/fs-xl/);
    expect(again.querySelector('.reader')!.className).toMatch(/no-tr/);
  });

  it('defaults to medium text with the translation on, and ignores junk in storage', () => {
    expect(getFontSize()).toBe('m');
    expect(getTranslation()).toBe('on');
    localStorage.setItem('masjid.fontSize', 'huge');
    localStorage.setItem('masjid.translation', 'maybe');
    expect(getFontSize()).toBe('m');
    expect(getTranslation()).toBe('on');
  });

  it('arabic is 28 / 34 / 42 px, the settings sheet opens and closes, and targets are at least 44px', () => {
    expect(FONT_PX).toEqual({ m: 28, l: 34, xl: 42 });
    for (const [k, px] of Object.entries(FONT_PX)) expect(CSS).toMatch(new RegExp(`\\.fs-${k} \\{[^}]*--ar-size: ${px}px`));
    expect(CSS).toMatch(/\.ayah \.t[^{]*\{[^}]*font-size: var\(--ar-size/);
    expect(CSS).toMatch(/\.ayah \.t[^{]*\{[^}]*Amiri Quran/);
    for (const sel of ['.ay-play', '.set-btn', '.seg button', '.surah-row']) expect(CSS, sel).toMatch(new RegExp(`${sel.replace('.', '\\.')}[^{]*\\{[^}]*min-height: 44px`));
    const el = renderSurah(surahFile(2), quranIndex, opts);
    const open = el.querySelector<HTMLButtonElement>('.set-btn')!;
    const sheet = el.querySelector<HTMLElement>('.sheet')!;
    expect(sheet.hidden).toBe(true);
    expect(open.getAttribute('aria-expanded')).toBe('false');
    open.click();
    expect(sheet.hidden).toBe(false);
    expect(open.getAttribute('aria-expanded')).toBe('true');
    open.click();
    expect(sheet.hidden).toBe(true);
  });

  it('scrolls to the ayah it was routed with', async () => {
    const scrolled: string[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push((this as HTMLElement).dataset.a ?? '?');
    });
    const el = renderSurah(surahFile(2), quranIndex, { ...opts, a: 2 });
    document.body.append(el);
    await Promise.resolve();
    expect(scrolled).toEqual(['2']);
    // an ayah the surah does not have is ignored
    scrolled.length = 0;
    document.body.append(renderSurah(surahFile(2), quranIndex, { ...opts, a: 99 }));
    await Promise.resolve();
    expect(scrolled).toEqual([]);
  });

  describe('last read', () => {
    type Entry = { target: Element; isIntersecting: boolean };
    let fire: (e: Entry[]) => void;
    let disconnected: boolean;
    beforeEach(() => {
      disconnected = false;
      vi.useFakeTimers();
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(cb: (e: Entry[]) => void) {
            fire = cb;
          }
          observe() {}
          unobserve() {}
          disconnect() {
            disconnected = true;
          }
        },
      );
    });
    const ayah = (el: HTMLElement, a: number) => el.querySelector(`.ayah[data-a="${a}"]`)!;

    it('saves lastRead after 2 s in view', () => {
      const el = renderSurah(surahFile(2), quranIndex, opts);
      document.body.append(el);
      fire([{ target: ayah(el, 3), isIntersecting: true }]);
      vi.advanceTimersByTime(1999);
      expect(localStorage.getItem('masjid.lastRead')).toBeNull();
      vi.advanceTimersByTime(1);
      expect(JSON.parse(localStorage.getItem('masjid.lastRead')!)).toEqual({ n: 2, a: 3 });
    });

    it('does not save an ayah that scrolled past within 2 s, and takes the top-most of several in view', () => {
      const el = renderSurah(surahFile(2), quranIndex, opts);
      fire([{ target: ayah(el, 1), isIntersecting: true }]);
      vi.advanceTimersByTime(1500);
      fire([{ target: ayah(el, 1), isIntersecting: false }]);
      vi.advanceTimersByTime(5000);
      expect(localStorage.getItem('masjid.lastRead')).toBeNull();
      fire([{ target: ayah(el, 3), isIntersecting: true }, { target: ayah(el, 2), isIntersecting: true }]);
      vi.advanceTimersByTime(2000);
      expect(JSON.parse(localStorage.getItem('masjid.lastRead')!)).toEqual({ n: 2, a: 2 });
    });

    it('stops when the view is disposed', () => {
      const el = renderSurah(surahFile(2), quranIndex, opts) as HTMLElement & { dispose?: () => void };
      fire([{ target: ayah(el, 2), isIntersecting: true }]);
      el.dispose!();
      expect(disconnected).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(localStorage.getItem('masjid.lastRead')).toBeNull();
    });
  });

  it('shows the heading from whichever known spelling the data uses (surahs 95 and 97 add a shadda)', () => {
    for (const [i, spelling] of [[0, 'plain'], [1, 'shadda']] as const) {
      const el = renderSurah(surahFile(95, spelling), quranIndex, opts);
      const heads = el.querySelectorAll('.bismillah');
      expect(heads, spelling).toHaveLength(1);
      expect(heads[0]!.textContent, spelling).toBe(BISMILLAH_SPELLINGS[i]);
      // heading + the rest of ayah 1 is the source's ayah 1, byte for byte
      expect(heads[0]!.textContent + el.querySelector('.ayah[data-a="1"] .t')!.textContent, spelling).toBe(ayahAr(95, 1, spelling));
    }
  });

  it('with no known bismillah in front of ayah 1 there is no heading and ayah 1 is shown whole', () => {
    const el = renderSurah(surahFile(95, 'none'), quranIndex, opts);
    expect(el.querySelector('.bismillah')).toBeNull();
    expect(el.querySelector('.ayah[data-a="1"] .t')!.textContent).toBe(ayahAr(95, 1, 'none'));
  });

  it('names a known reciter and falls back to the id', () => {
    const named = renderSurah(surahFile(3), quranIndex, { ...opts, reciter: 'Alafasy_64kbps' }).querySelector('.credits')!.textContent!;
    expect(named.includes('Mishary Rashid Alafasy')).toBe(true);
    expect(named.includes('Alafasy_64kbps')).toBe(false);
    expect(renderSurah(surahFile(3), quranIndex, { ...opts, reciter: 'Someone_Else' }).querySelector('.credits')!.textContent!.includes('Someone_Else')).toBe(true);
  });

  it('continue reading saves the ayah it jumped to, even a short one', () => {
    // Geometry model: 100 px per ayah (88 px tall), the jump leaves the ayah 12 px from the top, a 780 px viewport.
    vi.useFakeTimers();
    let offset = 0;
    let band: { top: number; bottom: number } = { top: 0, bottom: 0 };
    let fire!: (e: { target: Element; isIntersecting: boolean }[]) => void;
    let targets: Element[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof fire, o: { rootMargin: string }) {
          fire = cb;
          const [top, , bottom] = o.rootMargin.split(' ').map((v) => (v.endsWith('%') ? (parseFloat(v) / 100) * 780 : parseFloat(v)));
          band = { top: -top!, bottom: 780 + bottom! };
        }
        observe(e: Element) {
          targets.push(e);
        }
        disconnect() {}
      },
    );
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      offset = (Number((this as HTMLElement).dataset.a) - 1) * 100 - 12;
    });
    const el = renderSurah({ n: 2, ayahs: Array.from({ length: 30 }, (_, i) => ({ a: i + 1, ar: `x${i}`, id: 'i', en: 'e' })) }, quranIndex, { ...opts, a: 10 });
    document.body.append(el);
    return Promise.resolve().then(() => {
      const inBand = targets.filter((t) => {
        const top = (Number((t as HTMLElement).dataset.a) - 1) * 100 - offset;
        return top + 88 >= band.top && top <= band.bottom; // touching an edge counts, as in the spec
      });
      fire(inBand.map((target) => ({ target, isIntersecting: true })));
      vi.advanceTimersByTime(2000);
      expect(JSON.parse(localStorage.getItem('masjid.lastRead')!)).toEqual({ n: 2, a: 10 });
    });
  });
});

// The real data is built locally (gitignored); these checks run only where it exists.
const REAL = join(dirname(fileURLToPath(import.meta.url)), '../../../packages/quran/dist');
describe.skipIf(!existsSync(join(REAL, 'index.json')))('the real built data', () => {
  it('every surah except 1 and 9 gets exactly one heading, and heading + rest of ayah 1 is the source', () => {
    const index = JSON.parse(readFileSync(join(REAL, 'index.json'), 'utf8'));
    const bad: number[] = [];
    for (let n = 1; n <= 114; n++) {
      const file = JSON.parse(readFileSync(join(REAL, 'surah', `${String(n).padStart(3, '0')}.json`), 'utf8'));
      const el = renderSurah(file, index, opts);
      const heads = el.querySelectorAll('.bismillah');
      const want = n === 1 || n === 9 ? 0 : 1;
      const first = el.querySelector('.ayah[data-a="1"] .t')!.textContent;
      const whole = (heads[0]?.textContent ?? '') + first === file.ayahs[0].ar;
      if (heads.length !== want || !whole) bad.push(n);
    }
    expect(bad).toEqual([]);
  });
});
