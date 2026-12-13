// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioPlayer } from '../src/player';
import { Recitation } from '../src/recitation';
import { renderSurah } from '../src/views/quran-surah';
import { AYAHS, quranIndex, surahFile } from './quran-fixture';

const base = { lang: 'id', translation: 'on', fontSize: 'm' } as const;
const scrolled: string[] = [];

beforeEach(() => {
  document.head.innerHTML = '<meta name="masjid-api-base" content="">';
  document.body.innerHTML = '';
  scrolled.length = 0;
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn(async function (this: HTMLMediaElement) { this.dispatchEvent(new Event('play')); }) });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')); }) });
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    scrolled.push((this as HTMLElement).dataset.a ?? '?');
  });
});
afterEach(() => vi.restoreAllMocks());

function setup(n = 1, reciter: string | null = 'Test_64kbps') {
  const player = new AudioPlayer();
  const rec = new Recitation(player, reciter ?? 'unused', {
    ayahsIn: (s) => quranIndex.surahs[s - 1]!.ayahs,
    label: (s, a) => `${quranIndex.surahs[s - 1]!.tr} ${a}`,
  });
  const el = renderSurah(surahFile(n), quranIndex, { ...base, reciter, recitation: reciter ? rec : null });
  document.body.append(el);
  const current = () => [...el.querySelectorAll('.ayah[aria-current="true"]')].map((e) => (e as HTMLElement).dataset.a);
  return { player, rec, el, current };
}
const url = (n: number, a: number) => `/quran-audio/Test_64kbps/${String(n).padStart(3, '0')}${String(a).padStart(3, '0')}.mp3`;
const end = (p: AudioPlayer) => p.audio.dispatchEvent(new Event('ended'));

describe('recitation', () => {
  it('plays ayahs in order and highlights current', () => {
    const { player, rec, el, current } = setup(2);
    el.querySelector<HTMLButtonElement>('.ayah[data-a="2"] .ay-play')!.click();
    expect(player.state().src).toBe(url(2, 2));
    expect(player.state().playing).toBe(true);
    expect(player.state().title).toBe('Surah-2 2');
    expect(current()).toEqual(['2']);
    expect(scrolled).toEqual(['2']);
    // the next file is fetched ahead of time
    expect(rec.preloaded()).toBe(url(2, 3));

    end(player);
    expect(player.state().src).toBe(url(2, 3));
    expect(current()).toEqual(['3']);
    expect(scrolled).toEqual(['2', '3']);
    expect(rec.preloaded()).toBeNull(); // nothing follows the last ayah

    // the end of the surah stops: no highlight, no further file
    end(player);
    expect(player.state().src).toBe(url(2, 3));
    expect(player.state().playing).toBe(false);
    expect(current()).toEqual([]);
    expect(rec.current()).toBeNull();
    expect(AYAHS).toBe(3);
  });

  it('starts from ayah 1 on a surah and reports the position', () => {
    const { player, rec, current } = setup(112);
    rec.playFrom(112, 1);
    expect(player.state().src).toBe(url(1, 1)); // the bismillah comes first
    expect(rec.current()).toEqual({ n: 112, a: 0 });
    end(player);
    expect(player.state().src).toBe(url(112, 1));
    expect(rec.current()).toEqual({ n: 112, a: 1 });
    expect(current()).toEqual(['1']);
    rec.playFrom(112, 99); // not an ayah of the surah: ignored
    expect(rec.current()).toEqual({ n: 112, a: 1 });
  });

  it('tapping the ayah that is playing pauses it, and tapping again resumes', () => {
    const { player, el, current } = setup(1);
    const btn = el.querySelector<HTMLButtonElement>('.ayah[data-a="1"] .ay-play')!;
    btn.click();
    expect(player.state().playing).toBe(true);
    btn.click();
    expect(player.state().playing).toBe(false);
    expect(current()).toEqual(['1']); // still the place
    btn.click();
    expect(player.state().playing).toBe(true);
    expect(player.state().src).toBe(url(1, 1));
  });

  it('another source taking the player clears the highlight', () => {
    const { player, rec, current } = setup(1);
    rec.playFrom(1, 2);
    expect(current()).toEqual(['2']);
    player.play('/media/kajian.mp3', 'Kajian');
    expect(current()).toEqual([]);
    expect(rec.current()).toBeNull();
    end(player); // the recording ending must not advance a recitation that is no longer playing
    expect(player.state().src).toBe('/media/kajian.mp3');
  });

  it('a rebuilt view picks the highlight up again, and a disposed one is released', () => {
    const { player, rec, el } = setup(1);
    rec.playFrom(1, 2);
    const again = renderSurah(surahFile(1), quranIndex, { ...base, reciter: 'Test_64kbps', recitation: rec });
    document.body.replaceChildren(again);
    expect(again.querySelector('.ayah[data-a="2"]')!.getAttribute('aria-current')).toBe('true');
    (el as HTMLElement & { dispose?: () => void }).dispose!();
    (again as HTMLElement & { dispose?: () => void }).dispose!();
    const before = [...document.querySelectorAll('[aria-current="true"]')];
    end(player);
    expect(rec.current()).toEqual({ n: 1, a: 3 });
    expect(before.length).toBe(1);
    expect(again.querySelector('.ayah[data-a="3"]')!.hasAttribute('aria-current')).toBe(false); // nobody listening any more
  });

  it('surahs other than 1 and 9 start with the bismillah (001001) and its heading, then ayah 1', () => {
    const { player, rec, el } = setup(2);
    const head = el.querySelector('.bismillah')!;
    el.querySelector<HTMLButtonElement>('.ayah[data-a="1"] .ay-play')!.click();
    expect(player.state().src).toBe(url(1, 1));
    expect(rec.current()).toEqual({ n: 2, a: 0 });
    expect(head.getAttribute('aria-current')).toBe('true');
    expect(el.querySelectorAll('.ayah[aria-current="true"]')).toHaveLength(0);
    expect(rec.preloaded()).toBe(url(2, 1));
    end(player);
    expect(player.state().src).toBe(url(2, 1));
    expect(head.hasAttribute('aria-current')).toBe(false);
    expect(el.querySelector('.ayah[data-a="1"]')!.getAttribute('aria-current')).toBe('true');
    expect(player.state().title).toBe('Surah-2 1');
  });

  it('starting from a later ayah, or in surahs 1 and 9, has no bismillah item', () => {
    const { player, rec } = setup(2);
    rec.playFrom(2, 2);
    expect(player.state().src).toBe(url(2, 2));
    rec.playFrom(9, 1);
    expect(player.state().src).toBe(url(9, 1));
    rec.playFrom(1, 1); // surah 1's ayah 1 is the bismillah itself
    expect(player.state().src).toBe(url(1, 1));
    expect(rec.current()).toEqual({ n: 1, a: 1 });
  });

  it('replaying the last ayah from the mini-bar after the surah ended highlights it again', () => {
    const { player, rec, current } = setup(1);
    rec.playFrom(1, 3);
    end(player);
    expect(current()).toEqual([]);
    player.toggle(); // the mini-bar's play button
    expect(player.state().src).toBe(url(1, 3));
    expect(current()).toEqual(['3']);
    expect(rec.current()).toEqual({ n: 1, a: 3 });
    end(player);
    expect(current()).toEqual([]);
    // but not once something else has been played
    player.play('/media/k.mp3', 'K');
    player.play(url(1, 3), 'again');
    expect(current()).toEqual([]);
  });

  it('cancels the preload when the surah ends or another source takes the player', () => {
    const { player, rec } = setup(1);
    rec.playFrom(1, 1);
    expect(rec.preloaded()).toBe(url(1, 2));
    expect(rec.preloadElement()!.getAttribute('src')).toBe(url(1, 2));
    player.play('/media/k.mp3', 'K');
    expect(rec.preloaded()).toBeNull();
    expect(rec.preloadElement()!.hasAttribute('src')).toBe(false);
    rec.playFrom(1, 2);
    end(player);
    end(player); // end of surah
    expect(rec.preloadElement()!.hasAttribute('src')).toBe(false);
  });

  it('encodes the reciter in the URL', () => {
    const player = new AudioPlayer();
    const rec = new Recitation(player, 'A b/c', { ayahsIn: () => 3, label: () => 'x' });
    rec.playFrom(1, 1);
    expect(player.state().src).toBe('/quran-audio/A%20b%2Fc/001001.mp3');
  });

  it('play buttons hidden when recitation audio is absent', () => {
    const none = setup(1, null);
    expect(none.el.querySelector('.ay-play')).toBeNull();
    expect(none.el.querySelector('.ayah')).not.toBeNull();
    document.body.innerHTML = '';
    const some = setup(1, 'Test_64kbps');
    expect(some.el.querySelectorAll('.ay-play')).toHaveLength(AYAHS);
    for (const b of some.el.querySelectorAll('.ay-play')) expect(b.getAttribute('aria-label')).toMatch(/^Putar ayat \d$/);
  });
});
