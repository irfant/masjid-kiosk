// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeDay,
  parseSnapshot,
  zonedTimeToInstant,
  type ClockAssessment,
  type Lang,
  type Snapshot,
} from '@masjid/core';
import { nextPhoto, renderScreen, tick } from '../src/render';

// happy-dom replaces the global URL, so resolve paths from the file path instead.
const HERE = dirname(fileURLToPath(import.meta.url));

const sample = parseSnapshot(
  JSON.parse(readFileSync(join(HERE, '../../../fixtures/sample-snapshot.json'), 'utf8')),
);
const TZ = sample.mosque.timezone;
const local = (date: string, hhmm: string) => zonedTimeToInstant(date, hhmm, TZ);
const TRUSTED: ClockAssessment = { state: 'trusted', reason: 'ntp' };

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById('root')!;
});

function input(o: Partial<{ snapshot: Snapshot | null; screenId: string; lang: Lang; now: Date; clock: ClockAssessment; pairing: { code: string; expiresAt: string } | null }> = {}) {
  return {
    snapshot: sample as Snapshot | null,
    screenId: 'main',
    lang: 'id' as Lang,
    now: local('2026-11-22', '15:00'),
    clock: TRUSTED,
    ...o,
  };
}

const q = (sel: string) => root.querySelector<HTMLElement>(sel);

describe('renderScreen', () => {
  it('renders grid tiles from sample snapshot', () => {
    renderScreen(root, input());
    for (const sel of ['.t-hero', '.t-photo', '.t-verse', '.t-times', '.t-ann', '.t-sermon', '.t-agenda']) {
      expect(q(sel), sel).not.toBeNull();
    }
    expect(q('.m-name')!.textContent).toBe('Masjid Al-Ikhlas');
  });

  it('marks next prayer', () => {
    renderScreen(root, input({ now: local('2026-11-22', '15:00') }));
    expect(q('.t-times [data-p="ashar"]')!.classList.contains('is-next')).toBe(true);
    expect(q('[data-p="ashar"]')!.classList.contains('is-next')).toBe(true);
    expect(q('.t-times [data-p="dzuhur"]')!.classList.contains('is-past')).toBe(true);
    expect(q('.t-times [data-p="dzuhur"]')!.classList.contains('is-next')).toBe(false);
  });

  it('quiet overlay shown during quiet', () => {
    const day = computeDay(sample, '2026-11-22');
    const now = new Date(day.iqamah.ashar.getTime() + 2 * 60_000);
    for (const [lang, title] of [
      ['id', 'Sholat berjamaah sedang berlangsung'],
      ['en', 'Congregational prayer in progress'],
    ] as const) {
      renderScreen(root, input({ now, lang }));
      const ov = q('.ov')!;
      expect(ov.hidden).toBe(false);
      expect(ov.querySelector('.ov-t')!.textContent).toBe(title);
    }
    tick(root, input({ now: local('2026-11-22', '16:00'), lang: 'en' }));
    expect(q('.ov')!.hidden).toBe(true);
  });

  it('clock not set replaces times', () => {
    for (const [lang, text] of [
      ['id', 'Jam belum disetel'],
      ['en', 'Clock not set'],
    ] as const) {
      renderScreen(root, input({ lang, clock: { state: 'untrusted', reason: 'rtc-missing' } }));
      expect(q('.t-times')!.hidden).toBe(true);
      expect(q('.t-hero .cd')!.hidden).toBe(true);
      const banner = q('.clock-banner')!;
      expect(banner.hidden).toBe(false);
      expect(banner.textContent).toContain(text);
    }
  });

  it('clock not set hides the clock, both dates and the sun', () => {
    const UNTRUSTED: ClockAssessment = { state: 'untrusted', reason: 'time-went-back' };
    renderScreen(root, input({ clock: UNTRUSTED }));
    expect(q('[data-t="clock"]')!.textContent).toBe('--:--');
    expect(q('[data-t="sec"]')!.textContent).toBe('');
    expect(q('.tv-dates')!.hidden).toBe(true);
    expect(q('.arc .sun')!.style.display).toBe('none');
    expect(root.querySelectorAll('.is-next, .is-past').length).toBe(0);
    tick(root, input());
    expect(q('[data-t="clock"]')!.textContent).toBe('15:00');
    expect(q('[data-t="sec"]')!.textContent).toBe('00');
    expect(q('.tv-dates')!.hidden).toBe(false);
    expect(q('[data-t="date"]')!.textContent).toContain('22');
    expect(q('.arc .sun')!.style.display).toBe('');
  });

  it('setup screen shows no time while the clock is not set', () => {
    renderScreen(root, input({ snapshot: null, clock: { state: 'untrusted', reason: 'rtc-missing' } }));
    expect(q('[data-t="clock"]')!.textContent).toBe('--:--');
    tick(root, input({ snapshot: null }));
    expect(q('[data-t="clock"]')!.textContent).toMatch(/^\d{2}:\d{2}$/);
  });

  it('clock unverified shows badge but keeps times', () => {
    renderScreen(root, input({ clock: { state: 'unverified', reason: 'ntp-stale' } }));
    const badge = q('.clock-badge')!;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('Jam belum diverifikasi');
    expect(q('.t-times')!.hidden).toBe(false);
    expect(q('.t-hero .cd')!.hidden).toBe(false);
    expect(q('.clock-banner')!.hidden).toBe(true);
    tick(root, input());
    expect(q('.clock-badge')!.hidden).toBe(true);
  });

  it('renders setup screen without snapshot', () => {
    renderScreen(root, input({ snapshot: null }));
    const setup = q('.setup')!;
    expect(setup).not.toBeNull();
    expect(setup.textContent).toContain('Belum ada konten');
    expect(setup.textContent).toContain('Hubungkan perangkat ini ke dashboard masjid.');
    expect(setup.textContent).not.toContain('Masjid Al-Ikhlas');
    expect(q('.tv-grid')).toBeNull();
    expect(q('[data-t="clock"]')!.textContent).toMatch(/^\d{2}:\d{2}$/);
    renderScreen(root, input({ snapshot: null, lang: 'en' }));
    expect(q('.setup')!.textContent).toContain('No content yet');
  });

  it('setup screen shows pairing code from /api/pairing', () => {
    const now = local('2026-11-22', '15:00');
    const expiresAt = new Date(now.getTime() + 14 * 60_000 + 30_000).toISOString();
    renderScreen(root, input({ snapshot: null, now, pairing: { code: 'ABC234', expiresAt } }));
    const setup = q('.setup')!;
    expect(setup.textContent).toContain('Kode pemasangan');
    expect(setup.textContent).toContain('ABC234');
    expect(setup.textContent).toContain('Masukkan kode ini di dashboard: Layar → Pasang layar baru');
    expect(setup.textContent).not.toContain('Hubungkan perangkat ini');
    expect(q('[data-t="pcd"]')!.textContent).toBe('14:30');
    tick(root, input({ snapshot: null, now: new Date(now.getTime() + 5000), pairing: { code: 'ABC234', expiresAt } }));
    expect(q('[data-t="pcd"]')!.textContent).toBe('14:25');
    renderScreen(root, input({ snapshot: null, lang: 'en', pairing: { code: 'ABC234', expiresAt } }));
    expect(q('.setup')!.textContent).toContain('Pairing code');
    expect(q('.setup')!.textContent).toContain('Enter this code in the dashboard: Screens → Pair a new screen');
    // No pending code: the plain setup copy returns.
    renderScreen(root, input({ snapshot: null, lang: 'id', pairing: null }));
    expect(q('.setup')!.textContent).toContain('Hubungkan perangkat ini ke dashboard masjid.');
    expect(q('.setup')!.textContent).not.toContain('Kode pemasangan');
  });

  it('folds the announcement tile at tick time once every window has expired', () => {
    const s: Snapshot = {
      ...sample,
      version: 3,
      content: {
        ...sample.content,
        announcements: [{ text: { id: 'Sementara', en: 'Temporary' }, screens: 'all', until: '2026-11-22T10:00:00Z' }],
      },
    };
    renderScreen(root, input({ snapshot: s, now: new Date('2026-11-22T09:00:00Z') }));
    expect(q('.t-ann')!.hidden).toBe(false);
    expect(q('.t-times')!.style.gridRow).not.toBe('4 / 7');
    tick(root, input({ snapshot: s, now: new Date('2026-11-22T10:00:01Z') }));
    expect(q('.t-ann')!.hidden).toBe(true);
    expect(q('.t-times')!.style.gridRow).toBe('4 / 7');
    expect(q('.clock-banner')!.style.gridRow).toBe('4 / 7');
  });

  it('ticker hides news outside its window', () => {
    const s: Snapshot = {
      ...sample,
      version: 4,
      content: {
        ...sample.content,
        news: [
          { text: { id: 'Selalu', en: 'Always' } },
          { text: { id: 'Sudah lewat', en: 'Past' }, until: '2026-11-22T10:00:00Z' },
          { text: { id: 'Belum', en: 'Not yet' }, from: '2026-11-23T00:00:00Z' },
        ],
      },
    };
    renderScreen(root, input({ snapshot: s, now: new Date('2026-11-22T15:00:00Z') }));
    const ticker = [...root.querySelectorAll<HTMLElement>('.tk-i')].filter((e) => !e.hidden).map((e) => e.textContent).join();
    expect(ticker).toContain('Selalu');
    expect(ticker).not.toContain('Sudah lewat');
    expect(ticker).not.toContain('Belum');
  });

  it('announcement appears at its from and hides at its until on tick', () => {
    const s: Snapshot = {
      ...sample,
      version: 5,
      content: {
        ...sample.content,
        announcements: [
          { text: { id: 'Jendela', en: 'Window' }, screens: 'all', from: '2026-11-22T10:00:00Z', until: '2026-11-22T11:00:00Z' },
        ],
      },
    };
    renderScreen(root, input({ snapshot: s, now: new Date('2026-11-22T09:00:00Z') }));
    const item = () => q('.t-ann [data-ri]')!;
    expect(q('.t-ann')!.hidden).toBe(true);
    tick(root, input({ snapshot: s, now: new Date('2026-11-22T10:00:00Z') }));
    expect(q('.t-ann')!.hidden).toBe(false);
    expect(item().hasAttribute('data-off')).toBe(false);
    tick(root, input({ snapshot: s, now: new Date('2026-11-22T11:00:00Z') }));
    expect(q('.t-ann')!.hidden).toBe(true);
  });

  it('ticker drops news at its until on tick', () => {
    const s: Snapshot = {
      ...sample,
      version: 6,
      content: {
        ...sample.content,
        news: [
          { text: { id: 'Selalu', en: 'Always' } },
          { text: { id: 'Sementara', en: 'Temporary' }, until: '2026-11-22T10:00:00Z' },
          { text: { id: 'Nanti', en: 'Later' }, from: '2026-11-22T09:30:00Z' },
        ],
      },
    };
    renderScreen(root, input({ snapshot: s, now: new Date('2026-11-22T09:00:00Z') }));
    const shown = () => [...root.querySelectorAll<HTMLElement>('.tk-i')].filter((e) => !e.hidden).map((e) => e.textContent);
    expect(shown().join()).toContain('Sementara');
    expect(shown().join()).not.toContain('Nanti');
    tick(root, input({ snapshot: s, now: new Date('2026-11-22T09:30:00Z') }));
    expect(shown().join()).toContain('Nanti');
    tick(root, input({ snapshot: s, now: new Date('2026-11-22T10:00:00Z') }));
    expect(shown().join()).not.toContain('Sementara');
    expect(shown().join()).toContain('Selalu');
  });

  it('ticker hides entirely once every news item has expired', () => {
    const s: Snapshot = {
      ...sample,
      version: 7,
      content: { ...sample.content, news: [{ text: { id: 'Satu', en: 'One' }, until: '2026-11-22T10:00:00Z' }] },
    };
    renderScreen(root, input({ snapshot: s, now: new Date('2026-11-22T09:00:00Z') }));
    expect(q('.ticker')!.hidden).toBe(false);
    tick(root, input({ snapshot: s, now: new Date('2026-11-22T10:00:00Z') }));
    expect(q('.ticker')!.hidden).toBe(true);
    expect(q('.tv')!.classList.contains('no-ticker')).toBe(true);
  });

  it('shows a small pairing banner over normal content, never during quiet', () => {
    const now = local('2026-11-22', '15:00');
    const expiresAt = new Date(now.getTime() + 10 * 60_000).toISOString();
    const pairing = { code: 'XYZ789', expiresAt };
    renderScreen(root, input({ now, pairing }));
    const pb = q('.pair-banner')!;
    expect(pb.hidden).toBe(false);
    expect(pb.textContent).toContain('Kode pemasangan');
    expect(pb.textContent).toContain('XYZ789');
    expect(pb.textContent).toContain('Layar → Pasang layar baru');
    expect(q('[data-t="pcd"]')!.textContent).toBe('10:00');
    expect(q('.t-hero')).not.toBeNull();
    // Paired (no pending code): banner gone.
    tick(root, input({ now, pairing: null }));
    expect(q('.pair-banner')!.hidden).toBe(true);
    // Quiet period (inside Dzuhur iqamah window) hides it.
    const day = computeDay(sample, '2026-11-22');
    const quietNow = new Date(day.iqamah.dzuhur.getTime() + 60_000);
    tick(root, input({ now: quietNow, pairing }));
    expect(q('.ov')!.hidden).toBe(false);
    expect(q('.pair-banner')!.hidden).toBe(true);
  });

  it('empty tiles fold', () => {
    // The agenda tile lists weekly classes as well as events, so both are emptied.
    const bare: Snapshot = { ...sample, content: { ...sample.content, sermon: undefined, events: [], classes: [] } };
    renderScreen(root, input({ snapshot: bare }));
    expect(q('.t-sermon')).toBeNull();
    expect(q('.t-agenda')).toBeNull();
    expect(q('.t-verse')!.style.gridRow).toBe('4 / 7');
  });

  it('screen targeting', () => {
    const text = { id: 'Khusus ruang muslimah', en: "Women's hall only" };
    const s: Snapshot = {
      ...sample,
      version: 2,
      content: { ...sample.content, announcements: [{ text, screens: ['women'] }] },
    };
    renderScreen(root, input({ snapshot: s, screenId: 'main' }));
    expect(root.textContent).not.toContain(text.id);
    renderScreen(root, input({ snapshot: s, screenId: 'women' }));
    expect(q('.t-ann')!.textContent).toContain(text.id);
  });

  it('long text is clamped', () => {
    const long = 'Masjid '.repeat(43).slice(0, 300);
    const s: Snapshot = {
      ...sample,
      mosque: { ...sample.mosque, name: long },
      content: { ...sample.content, announcements: [{ text: { id: long, en: long }, screens: 'all' }] },
    };
    renderScreen(root, input({ snapshot: s }));
    expect(q('.m-name')!.classList.contains('clamp-1')).toBe(true);
    expect(q('.t-ann [data-ri]')!.classList.contains('clamp-2')).toBe(true);
    const css = readFileSync(join(HERE, '../src/styles.css'), 'utf8');
    expect(css).toMatch(/\.clamp-1\s*\{[^}]*-webkit-line-clamp:\s*1/);
    expect(css).toMatch(/\.clamp-2\s*\{[^}]*-webkit-line-clamp:\s*2/);
  });

  it('date line updates across midnight', () => {
    const before = local('2026-11-22', '23:59');
    renderScreen(root, input({ now: new Date(before.getTime() + 59_000) }));
    const date1 = q('[data-t="date"]')!.textContent;
    const hijri1 = q('[data-t="hijri"]')!.textContent;
    expect(date1).toContain('22');
    tick(root, input({ now: new Date(local('2026-11-23', '00:00').getTime() + 1_000) }));
    expect(q('[data-t="date"]')!.textContent).not.toBe(date1);
    expect(q('[data-t="date"]')!.textContent).toContain('23');
    expect(q('[data-t="hijri"]')!.textContent).not.toBe(hijri1);
  });

  it('retries a build that threw for the same version', () => {
    const broken = { ...sample, version: 7, content: { ...sample.content, photos: undefined } } as unknown as Snapshot;
    expect(() => renderScreen(root, input({ snapshot: broken }))).toThrow();
    renderScreen(root, input({ snapshot: { ...sample, version: 7 } }));
    expect(q('.tv-grid')).not.toBeNull();
  });

  it('a hundred ticks on one date build no Intl formatters (I2)', () => {
    const start = local('2026-11-22', '15:00');
    renderScreen(root, input({ now: start }));
    const Real = Intl.DateTimeFormat;
    let built = 0;
    Intl.DateTimeFormat = class extends Real {
      constructor(...a: ConstructorParameters<typeof Real>) {
        super(...a);
        built++;
      }
    } as typeof Real;
    try {
      for (let i = 1; i <= 100; i++) tick(root, input({ now: new Date(start.getTime() + i * 1000) }));
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });

  it('shows Imsak (Subuh - 10 min) only in Ramadan, never as a countdown target (I5)', () => {
    const ramadan = '2027-02-15';
    const day = computeDay(sample, ramadan);
    const imsak = new Date(day.adhan.subuh.getTime() - 10 * 60_000);
    const hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    for (const [lang, label] of [['id', 'Imsak'], ['en', 'Imsak']] as const) {
      renderScreen(root, input({ now: new Date(imsak.getTime() + 60_000), lang }));
      const el = q('.t-times [data-x="imsak"]')!;
      expect(el, lang).not.toBeNull();
      expect(el.textContent).toContain(label);
      expect(el.textContent).toContain(hm(imsak));
      // Between Imsak and Subuh the countdown is still to Subuh.
      expect(q('[data-t="name"]')!.textContent).toBe(lang === 'id' ? 'Subuh' : 'Fajr');
      expect(q('[data-t="cd"]')!.textContent).toBe('09:00');
    }
    renderScreen(root, input({ now: local('2026-11-22', '03:00') }));
    expect(q('[data-x="imsak"]')).toBeNull();
  });

  it("labels Dzuhur as Jumat / Jumu'ah on Fridays (M6)", () => {
    const friday = local('2026-11-27', '10:00');
    for (const [lang, label] of [['id', 'Jumat'], ['en', "Jumu'ah"]] as const) {
      renderScreen(root, input({ now: friday, lang }));
      expect(q('.t-times [data-p="dzuhur"] .n')!.textContent).toBe(label);
      expect(q('[data-t="name"]')!.textContent).toBe(label);
    }
    renderScreen(root, input({ now: local('2026-11-26', '10:00'), lang: 'en' }));
    expect(q('.t-times [data-p="dzuhur"] .n')!.textContent).toBe('Dhuhr');
    expect(q('[data-t="name"]')!.textContent).toBe('Dhuhr');
  });

  describe('photo and video rotation (R24, I4c)', () => {
    const p0 = sample.content.photos[0]!;
    const withMedia = (files: [string, 'image' | 'video'][], version = 50): Snapshot => ({
      ...sample,
      version,
      content: { ...sample.content, photos: files.map(([file, kind]) => ({ ...p0, file, kind })) },
    });
    const figs = () => [...root.querySelectorAll<HTMLElement>('.photo')];
    const current = () => figs().findIndex((f) => f.classList.contains('on'));
    const srcs = () => figs().map((f) => f.querySelector('img, video')!.getAttribute('src'));
    let played: HTMLMediaElement[];
    let paused: HTMLMediaElement[];
    beforeEach(() => {
      played = [];
      paused = [];
      // happy-dom has no media pipeline: record the calls instead.
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        played.push(this);
        Object.defineProperty(this, 'paused', { value: false, configurable: true });
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
        paused.push(this);
        Object.defineProperty(this, 'paused', { value: true, configurable: true });
      };
    });

    it('a video item is a muted, looping, inline video that plays only while current', () => {
      renderScreen(root, input({ snapshot: withMedia([['a.jpg', 'image'], ['sample.mp4', 'video'], ['b.jpg', 'image']]) }));
      const v = root.querySelector('video')!;
      expect(v.hasAttribute('muted') && v.hasAttribute('loop') && v.hasAttribute('playsinline')).toBe(true);
      expect(v.getAttribute('src')).toBeNull(); // not current: no decoder held
      nextPhoto(root);
      expect(current()).toBe(1);
      expect(v.getAttribute('src')).toBe('/media/sample.mp4');
      expect(v.muted).toBe(true);
      expect(played).toContain(v);
      nextPhoto(root);
      expect(paused).toContain(v);
      expect(v.getAttribute('src')).toBeNull();
    });

    it('the video is paused during a quiet period and resumes after', () => {
      const s = withMedia([['sample.mp4', 'video'], ['a.jpg', 'image']], 51);
      const day = computeDay(s, '2026-11-22');
      renderScreen(root, input({ snapshot: s }));
      const v = root.querySelector('video')!;
      expect(v.getAttribute('src')).not.toBeNull();
      expect(played).toContain(v);
      tick(root, input({ snapshot: s, now: new Date(day.iqamah.ashar.getTime() + 60_000) }));
      expect(q('.ov')!.hidden).toBe(false);
      expect(v.paused).toBe(true);
      played = [];
      tick(root, input({ snapshot: s, now: new Date(day.iqamah.ashar.getTime() + 30 * 60_000) }));
      expect(q('.ov')!.hidden).toBe(true);
      expect(played).toContain(v);
    });

    it('images keep a src only while previous (fading out), current or next', () => {
      const s = withMedia(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => [`${n}.jpg`, 'image'] as [string, 'image']), 52);
      renderScreen(root, input({ snapshot: s }));
      expect(srcs().map(Boolean)).toEqual([true, true, false, false, false, false]);
      for (let i = 0; i < 4; i++) nextPhoto(root);
      expect(current()).toBe(4);
      expect(srcs().map(Boolean)).toEqual([false, false, false, true, true, true]);
      nextPhoto(root);
      expect(current()).toBe(5);
      expect(srcs().map(Boolean)).toEqual([true, false, false, false, true, true]);
    });
  });
});
