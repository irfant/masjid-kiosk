// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseSnapshot } from '@masjid/core';
import { cards, isCaptiveSheet, phoneAnnouncements, renderHome } from '../src/views/home';
import { hubNow, resetClock, syncTime } from '../src/clock';

const HERE = dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8'));
const now = new Date('2026-11-22T05:00:00Z');
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetClock(); });

const withAnnouncements = (screens: Array<'all' | string[]>) => {
  const j = structuredClone(base);
  j.content.announcements = screens.map((s, i) => ({ text: { id: `Pengumuman ${i}`, en: `Notice ${i}` }, screens: s }));
  return parseSnapshot(j);
};

describe('phone announcements', () => {
  it('shows mosque-wide announcements only', () => {
    const s = withAnnouncements(['all', ['phone'], ['tv1']]);
    expect(phoneAnnouncements(s, now).map((a) => a.text.en)).toEqual(['Notice 0']);
  });

  it('an announcement targeted at a screen keyed "phone" does not show', () => {
    const s = withAnnouncements([['phone']]);
    expect(phoneAnnouncements(s, now)).toEqual([]);
    expect(cards(s, 'en', now)).not.toContain('Notice 0');
  });

  it('respects the announcement window', () => {
    const j = structuredClone(base);
    j.content.announcements = [{ text: { id: 'x', en: 'old' }, screens: 'all', until: '2026-11-01T00:00:00Z' }];
    expect(phoneAnnouncements(parseSnapshot(j), now)).toEqual([]);
  });
});

const snap = (edit?: (j: any) => void) => { const j = structuredClone(base); edit?.(j); return parseSnapshot(j); };
// 15:00 in Jakarta: Ashar is next.
const afternoon = new Date('2026-11-22T08:00:00Z');
const hrefs = (el: HTMLElement) => [...el.querySelectorAll('.bento a')].map((a) => a.getAttribute('href'));

describe('home view', () => {
  it('shows next prayer from hub time', async () => {
    const hero = renderHome(snap(), afternoon, 'id', 'trusted').querySelector('.hero')!;
    expect(hero.querySelector('h2')?.textContent).toBe('Ashar');
    expect(hero.querySelector('.big')?.textContent).toMatch(/^\d\d:\d\d$/);
    expect(hero.textContent).toMatch(/dalam \d+ m/);
    expect(hero.textContent).toMatch(/Iqamah \d\d:\d\d/);

    // The countdown runs on the hub's clock: a phone that is an hour off still shows the hub's prayer.
    const phoneNow = new Date('2026-11-22T09:00:00Z').getTime();
    vi.spyOn(Date, 'now').mockReturnValue(phoneNow);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ now: afternoon.toISOString(), clock: { state: 'unverified', reason: 'ntp-stale' } }), { status: 200 })));
    await syncTime();
    expect(hubNow().getTime()).toBe(afternoon.getTime());
  });

  it('keeps ticking from the hub offset as the phone clock advances', async () => {
    const phone = new Date('2026-11-22T09:00:00Z').getTime();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(phone);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ now: afternoon.toISOString(), clock: { state: 'trusted', reason: 'ntp' } }), { status: 200 })));
    await syncTime();
    spy.mockReturnValue(phone + 90_000);
    expect(hubNow().getTime()).toBe(afternoon.getTime() + 90_000);
  });

  it('shows clock-not-set when hub clock untrusted', () => {
    const el = renderHome(snap(), afternoon, 'id', 'untrusted');
    expect(el.querySelector('.hero')?.textContent).toContain('Jam belum disetel');
    expect(el.querySelector('.strip')).toBeNull();
    expect(el.querySelector('.hero')?.textContent).not.toMatch(/\d\d:\d\d/);
    expect(renderHome(snap(), afternoon, 'en', 'untrusted').querySelector('.hero')?.textContent).toContain('Clock not set');
  });

  it('marks an unverified clock but still shows the times', () => {
    const el = renderHome(snap(), afternoon, 'id', 'unverified');
    expect(el.querySelectorAll('.strip .pt')).toHaveLength(6);
    expect(el.textContent).toContain('Jam belum diverifikasi');
  });

  it('says it is connecting to the hub clock before the first answer', () => {
    const el = renderHome(snap(), afternoon, 'id', 'pending');
    expect(el.querySelector('.hero')?.textContent).toContain('Menghubungkan ke jam masjid');
    expect(renderHome(snap(), afternoon, 'en', 'pending').querySelector('.hero')?.textContent).toContain('Connecting to the mosque clock');
    expect(el.querySelector('.hero')).not.toBeNull();
    expect(el.querySelector('.strip')).toBeNull();
  });

  it("folds empty tiles but keeps Al-Qur'an", () => {
    const full = renderHome(snap((j) => {
      j.content.photos = [...j.content.photos, { kind: 'video', file: 'v.mp4', phone: 'v-phone.mp4', name: 'v', place: { id: 'x', en: 'x' }, credit: 'c', licence: 'l' }];
    }), afternoon, 'id', 'trusted');
    expect(hrefs(full)).toEqual(['#/quran', '#/classes', '#/audio', '#/gallery', '#/video']);
    const bare = renderHome(snap((j) => { j.content.audio = []; j.content.photos = []; j.content.classes = []; }), afternoon, 'id', 'trusted');
    expect(hrefs(bare)).toEqual(['#/quran']);
    // a video with no phone variant does not earn a Video tile
    const tvOnly = renderHome(snap((j) => { j.content.photos = [{ kind: 'video', file: 'v.mp4', name: 'v', place: { id: 'x', en: 'x' }, credit: 'c', licence: 'l' }]; }), afternoon, 'id', 'trusted');
    expect(hrefs(tvOnly)).not.toContain('#/video');
    expect(hrefs(tvOnly)).not.toContain('#/gallery');
  });

  it('captive hint only in captive user agents', () => {
    const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 CaptiveNetworkSupport-355.60.2 wispr';
    const androidWebView = 'Mozilla/5.0 (Linux; Android 13; Pixel 6 Build/TQ3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36';
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    const chrome = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
    expect([ios, androidWebView, safari, chrome].map(isCaptiveSheet)).toEqual([true, true, false, false]);

    vi.stubGlobal('navigator', { userAgent: ios });
    const hint = renderHome(snap(), afternoon, 'id', 'trusted').querySelector('.captive');
    expect(hint?.textContent).toContain('Buka di peramban');
    expect(hint?.textContent).toContain('http://masjid.local/m/');
    expect(hint?.textContent).toContain('http://10.80.0.1/m/');
    vi.stubGlobal('navigator', { userAgent: safari });
    expect(renderHome(snap(), afternoon, 'id', 'trusted').querySelector('.captive')).toBeNull();
  });

  it('lists visible news and a different verse per visit seed', () => {
    const s = snap((j) => {
      j.content.news = [{ text: { id: 'Berita satu', en: 'News one' } }, { text: { id: 'Lama', en: 'Old' }, until: '2026-11-01T00:00:00Z' }];
      j.content.quotes = [0, 1].map((i) => ({ kind: 'verse', ar: 'ا', text: { id: `Ayat ${i}`, en: `Verse ${i}` }, ref: { id: 'r', en: 'r' } }));
    });
    const el = renderHome(s, afternoon, 'id', 'trusted', 0);
    expect(el.querySelector('.news')?.textContent).toContain('Berita satu');
    expect(el.querySelector('.news')?.textContent).not.toContain('Lama');
    expect(el.querySelector('.verse')?.textContent).toContain('Ayat 0');
    expect(renderHome(s, afternoon, 'id', 'trusted', 0.9).querySelector('.verse')?.textContent).toContain('Ayat 1');
  });
});
