// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAudio } from '../src/views/audio';
import { AudioPlayer } from '../src/player';
import { stubStorages } from './memory-storage';
import { sample, sampleJson } from './fixture';

const rec = (file: string, kind: string, date: string | undefined, durationS?: number) => ({
  file, kind, ...(date ? { date } : {}), ...(durationS ? { durationS } : {}), title: { id: `T ${file}`, en: `T ${file}` }, speaker: 'Ustadz', bytes: 10,
});

beforeEach(() => {
  document.head.innerHTML = '<meta name="masjid-api-base" content="">';
  document.body.innerHTML = '';
  // happy-dom has no media pipeline; record the calls instead.
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn(async function (this: HTMLMediaElement) { this.dispatchEvent(new Event('play')); }) });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')); }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('recordings view', () => {
  it('groups recordings by kind newest first', () => {
    const s = sample((j) => (j.content.audio = [
      rec('c-old.mp3', 'class', '2026-10-01'),
      rec('o1.mp3', 'other', '2026-11-01'),
      rec('s-old.mp3', 'sermon', '2026-09-01'),
      rec('s-new.mp3', 'sermon', '2026-11-20', 1830),
      rec('c-new.mp3', 'class', '2026-11-10'),
      rec('s-undated.mp3', 'sermon', undefined),
    ]));
    const el = renderAudio(s, new Date('2026-11-22T05:00:00Z'), 'id', new AudioPlayer());
    const groups = [...el.querySelectorAll('section')];
    expect(groups.map((g) => g.querySelector('h3')?.textContent)).toEqual(['Khutbah', 'Kajian', 'Lainnya']);
    const files = (g: Element) => [...g.querySelectorAll('button[data-file]')].map((b) => (b as HTMLElement).dataset.file);
    expect(files(groups[0]!)).toEqual(['s-new.mp3', 's-old.mp3', 's-undated.mp3']);
    expect(files(groups[1]!)).toEqual(['c-new.mp3', 'c-old.mp3']);
    expect(groups[0]!.textContent).toContain('30:30');
  });

  it('plays through the shared player and marks the playing item', () => {
    const s = sample();
    const player = new AudioPlayer();
    const el = renderAudio(s, new Date(), 'id', player);
    document.body.append(el);
    const btn = el.querySelector<HTMLButtonElement>('button[data-file]')!;
    btn.click();
    expect(player.state().src).toContain(`/media/${encodeURIComponent(btn.dataset.file!)}`);
    expect(player.state().playing).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('view listeners', () => {
  it('re-rendering does not pile up player listeners', async () => {
    const p = new AudioPlayer();
    const s = sample();
    for (let i = 0; i < 3; i++) {
      document.body.replaceChildren(renderAudio(s, new Date(), 'id', p));
      await Promise.resolve();
    }
    expect(p.listenerCount()).toBe(3);
    p.play('/media/a.mp3', 'A'); // the views that left the page retire on the next change
    expect(p.listenerCount()).toBe(1);
  });

  it('dispose() retires the listener at once', () => {
    const p = new AudioPlayer();
    const el = renderAudio(sample(), new Date(), 'id', p) as HTMLElement & { dispose?: () => void };
    expect(p.listenerCount()).toBe(1);
    el.dispose!();
    expect(p.listenerCount()).toBe(0);
  });
});

describe('AudioPlayer', () => {
  it('plays, pauses, seeks and reports changes', () => {
    const p = new AudioPlayer();
    const seen: boolean[] = [];
    p.onChange((s) => seen.push(s.playing));
    p.play('/media/a.mp3', 'A');
    expect(p.state()).toMatchObject({ src: '/media/a.mp3', title: 'A', playing: true });
    p.pause();
    expect(p.state().playing).toBe(false);
    p.seek(42);
    expect(p.audio.currentTime).toBe(42);
    expect(seen).toContain(true);
    expect(seen).toContain(false);
  });

  it('a second caller can take over and gets its own onEnded; the first one is dropped', () => {
    const p = new AudioPlayer();
    const a = vi.fn();
    const b = vi.fn();
    p.play('/media/a.mp3', 'A', { onEnded: a });
    p.play('/quran-audio/1.mp3', 'Al-Fatihah', { onEnded: b });
    expect(p.state().title).toBe('Al-Fatihah');
    p.audio.dispatchEvent(new Event('ended'));
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
  });

  it('mounts a mini-bar showing the title, a play/pause button and a scrubber', () => {
    const p = new AudioPlayer();
    p.mount(document.body);
    const bar = document.querySelector('.minibar') as HTMLElement;
    expect(bar.hidden).toBe(true); // nothing loaded yet
    p.play('/media/a.mp3', 'Kajian A');
    expect(bar.hidden).toBe(false);
    expect(bar.textContent).toContain('Kajian A');
    expect(bar.querySelector('input[type="range"]')).not.toBeNull();
    bar.querySelector<HTMLButtonElement>('button')!.click();
    expect(p.state().playing).toBe(false);
  });
});

describe('player across routes', () => {
  it('player persists across route change', async () => {
    stubStorages();
    document.head.innerHTML = '<meta name="theme-color" content="#000"><meta name="masjid-api-base" content="">';
    document.body.innerHTML = '<div id="app"></div>';
    vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(u === '/api/time' ? JSON.stringify({ now: new Date().toISOString(), clock: { state: 'trusted', reason: 'ntp' } }) : sampleJson, { status: 200 })));
    location.hash = '#/audio';
    await import('../src/main');
    await new Promise((r) => setTimeout(r, 30));

    const first = document.querySelector<HTMLButtonElement>('#app button[data-file]')!;
    first.click();
    first.focus();
    // the 60 s rebuild keeps keyboard focus on the same recording
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 30));
    expect((document.activeElement as HTMLElement).dataset.file).toBe(first.dataset.file);
    const audio = document.querySelector('audio')!;
    const bar = document.querySelector('.minibar') as HTMLElement;
    expect(bar.hidden).toBe(false);

    for (const hash of ['#/classes', '#/', '#/agenda']) {
      location.hash = hash;
      window.dispatchEvent(new Event('hashchange'));
      expect(document.querySelector('.minibar')).toBe(bar);
      expect(document.querySelector('audio')).toBe(audio);
      expect(bar.hidden).toBe(false);
      expect(document.getElementById('app')!.contains(bar)).toBe(false);
    }
  });
});
