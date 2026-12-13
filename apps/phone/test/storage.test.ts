// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { stubStorages } from './memory-storage';
import { sampleJson } from './fixture';
import { quranIndex, surahFile } from './quran-fixture';

const ALLOWED = new Set(['masjid.lang', 'masjid.fontSize', 'masjid.translation', 'masjid.lastRead']);
const settle = () => new Promise((r) => setTimeout(r, 30));

describe('privacy', () => {
  it('stores only the four allowed localStorage keys', async () => {
    stubStorages();
    Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn(async () => {}) });
    document.head.innerHTML = '<meta name="theme-color" content="#000"><meta name="masjid-api-base" content=""><meta name="masjid-source-url" content="https://example.org/masjid-kiosk">';
    document.body.innerHTML = '<div id="app"></div>';
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
      requested.push(u);
      expect(init?.credentials ?? 'same-origin').not.toBe('include');
      if (u === '/api/time') return new Response(JSON.stringify({ now: new Date().toISOString(), clock: { state: 'trusted', reason: 'ntp' } }), { status: 200 });
      if (u === '/api/quran-audio') return new Response(JSON.stringify({ reciter: 'Mishary Alafasy' }), { status: 200 });
      if (u === 'quran/index.json') return new Response(JSON.stringify(quranIndex), { status: 200 });
      const surah = /^quran\/surah\/(\d{3})\.json$/.exec(u);
      if (surah) return new Response(JSON.stringify(surahFile(Number(surah[1]))), { status: 200 });
      return new Response(sampleJson, { status: 200 });
    }));
    await import('../src/main');
    await settle();

    const app = document.getElementById('app')!;
    for (const hash of ['#/', '#/quran', '#/quran/2', '#/quran/3/2', '#/classes', '#/agenda', '#/audio', '#/gallery', '#/video', '#/about', '#/nope']) {
      location.hash = hash;
      window.dispatchEvent(new Event('hashchange'));
      await settle();
      // every control on the page
      // the reader's controls are driven too: settings sheet, text size, translation, and a recitation play button
      if (hash.startsWith('#/quran/')) {
        expect(app.querySelector('.reader'), hash).not.toBeNull();
        expect(app.querySelector('.ay-play'), hash).not.toBeNull(); // /api/quran-audio names a reciter
        for (const sel of ['.set-btn', '[data-font="xl"]', '[data-font="l"]', '[data-translation="off"]', '[data-translation="on"]', '.ay-play']) app.querySelector<HTMLElement>(sel)!.click();
      }
      for (const c of app.querySelectorAll<HTMLElement>('button, a[href^="#"]')) {
        if (c instanceof HTMLAnchorElement) continue; // navigation is covered by the loop
        c.click();
      }
      app.querySelector<HTMLElement>('[data-act="lang"]')?.click();
      document.querySelectorAll<HTMLButtonElement>('.minibar button').forEach((b) => b.click());
      document.querySelectorAll<HTMLInputElement>('.minibar input').forEach((i) => { i.value = '5'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
    }
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();

    // the reader is not rebuilt by the background refresh (the scroll place and search text survive it)
    location.hash = '#/quran/2';
    window.dispatchEvent(new Event('hashchange'));
    await settle();
    const reader = app.querySelector('.reader');
    expect(reader).not.toBeNull();
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(app.querySelector('.reader')).toBe(reader);
    expect(requested).toContain('quran/surah/002.json');

    expect(requested.length).toBeGreaterThan(2);
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);
    expect(keys).toContain('masjid.lang'); // the toggle was driven, so the check below is not vacuous
    expect(keys).toContain('masjid.fontSize');
    expect(keys).toContain('masjid.translation');
    expect(localStorage.getItem('masjid.fontSize')).toMatch(/^(m|l|xl)$/);
    for (const k of keys) expect(ALLOWED.has(k), k).toBe(true);
    expect(document.cookie).toBe('');
    // nothing is sent anywhere but this origin
    for (const u of requested) expect(u, u).not.toMatch(/^[a-z]+:\/\//i);
  });
});
