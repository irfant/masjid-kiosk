// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { stubStorages } from './memory-storage';
import { sampleJson } from './fixture';

// 15:00 in Jakarta on the fixture's Sunday: the hub says so while this machine's own clock says something else.
const HUB_TIME = '2026-11-22T08:00:00.000Z';
const flush = () => vi.advanceTimersByTimeAsync(50);
let timeCalls = 0;
let hubUp = false;

beforeAll(async () => {
  stubStorages();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  document.head.innerHTML = '<meta name="theme-color" content="#000"><meta name="masjid-api-base" content="">';
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    if (u === '/api/time') {
      timeCalls++;
      if (!hubUp) throw new TypeError('hub not reachable yet');
      return new Response(JSON.stringify({ now: HUB_TIME, clock: { state: 'trusted', reason: 'ntp' } }), { status: 200 });
    }
    return new Response(u === '/api/snapshot' ? sampleJson : '', { status: u === '/api/snapshot' ? 200 : 404 });
  }));
  await import('../src/main');
  await flush();
});
afterAll(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('hub clock on the page', () => {
  it('first time failure shows connecting, not clock-not-set', () => {
    const hero = document.querySelector('.hero')!;
    expect(hero.textContent).toContain('Menghubungkan ke jam masjid');
    expect(hero.textContent).not.toContain('Jam belum disetel');
    expect(document.querySelector('.strip')).toBeNull();
    expect(timeCalls).toBe(1);
  });

  it('retries after 15 s and shows times once trusted, rendered on hub time', async () => {
    await vi.advanceTimersByTimeAsync(14_000);
    expect(timeCalls).toBe(1);
    hubUp = true;
    await vi.advanceTimersByTimeAsync(1_500);
    expect(timeCalls).toBe(2);
    expect(document.querySelectorAll('.strip .pt')).toHaveLength(6);
    // the hub says 15:00 Jakarta time, so the next prayer is Ashar whatever this machine's clock says
    expect(document.querySelector('.hero h2')?.textContent).toBe('Ashar');
    expect(document.querySelector('.hero')?.textContent).not.toContain('Menghubungkan');
  });

  it('goes back to the 5 minute sync after an answer', async () => {
    const before = timeCalls;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(timeCalls).toBe(before);
    await vi.advanceTimersByTimeAsync(4 * 60_000 + 1_000);
    expect(timeCalls).toBe(before + 1);
  });
});
