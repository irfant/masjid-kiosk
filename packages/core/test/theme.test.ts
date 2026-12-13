import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED_FONTS,
  ThemeSchema,
  checkThemeContrast,
  contrastRatio,
  skyPeriodAt,
  type Theme,
} from '../src/theme';
import type { DaySchedule } from '../src/prayer';

const names = ['langit-nusantara', 'teduh', 'ramadan'];
const load = (n: string): Theme =>
  JSON.parse(readFileSync(new URL(`../../../themes/${n}.json`, import.meta.url), 'utf8'));

describe('ThemeSchema', () => {
  it('all shipped themes parse', () => {
    for (const n of names) expect(ThemeSchema.parse(load(n)).id).toBe(n);
  });

  it('rejects unbundled font', () => {
    const t: any = load('teduh');
    t.fonts.display = 'Comic Sans MS';
    expect(() => ThemeSchema.parse(t)).toThrow();
  });

  it('only bundles the expected fonts', () => {
    expect(BUNDLED_FONTS).toContain('Bricolage Grotesque');
  });

  it('rejects a malformed colour', () => {
    const t: any = load('teduh');
    t.sky.pagi.text = 'white';
    expect(() => ThemeSchema.parse(t)).toThrow();
  });
});

describe('contrast', () => {
  it('contrast ratio of black on white is 21', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
  });

  it('composites rgba foreground over the background', () => {
    // 50% black over white is mid grey #808080 (about 3.95:1 against white).
    expect(contrastRatio('rgba(0,0,0,.5)', '#FFFFFF')).toBeCloseTo(3.95, 1);
  });

  it('shipped themes pass contrast', () => {
    for (const n of names) {
      const r = checkThemeContrast(load(n));
      expect({ n, failures: r.failures }).toEqual({ n, failures: [] });
      expect(r.ok).toBe(true);
    }
  });

  it('detects failing theme', () => {
    const t = load('langit-nusantara');
    t.roles.verse.fg = '#EEEEEE';
    const r = checkThemeContrast(t);
    expect(r.ok).toBe(false);
    expect(r.failures.some((f) => f.startsWith('roles.verse '))).toBe(true);
  });

  it('names sky failures precisely', () => {
    const t = load('langit-nusantara');
    t.sky.pagi.text = '#A9D2EC';
    const r = checkThemeContrast(t);
    expect(r.failures.some((f) => /^sky\.pagi\.text-on-sky \d+(\.\d+)? < 3$/.test(f))).toBe(true);
  });

  it('detects unreadable accent', () => {
    const t = load('langit-nusantara');
    t.roles.verse.accent = '#F0EFEB';
    const r = checkThemeContrast(t);
    expect(r.failures.some((f) => f.startsWith('roles.verse.accent '))).toBe(true);
  });

  it('detects unreadable chip', () => {
    const t = load('langit-nusantara');
    t.roles.ticker.chipFg = t.roles.ticker.chipBg;
    expect(checkThemeContrast(t).failures.some((f) => f.startsWith('roles.ticker.chip '))).toBe(true);
    const u = load('langit-nusantara');
    u.roles.ticker.chipBg = '#0A1030';
    expect(
      checkThemeContrast(u).failures.some((f) => f.startsWith('roles.ticker.chip-on-ticker')),
    ).toBe(true);
  });

  it('checks rgba role backgrounds against every period', () => {
    const t = load('langit-nusantara');
    t.roles.agenda.fg = '#999999';
    const r = checkThemeContrast(t);
    expect(r.failures.some((f) => f.startsWith('roles.agenda'))).toBe(true);
  });
});

describe('skyPeriodAt', () => {
  const at = (hhmm: string) => new Date(`2026-11-27T${hhmm}:00+07:00`);
  const day: DaySchedule = {
    date: '2026-11-27',
    tz: 'Asia/Jakarta',
    adhan: {
      subuh: at('04:01'),
      terbit: at('05:19'),
      dzuhur: at('11:39'),
      ashar: at('15:02'),
      maghrib: at('17:54'),
      isya: at('19:07'),
    },
    iqamah: {} as DaySchedule['iqamah'],
    isFriday: true,
  };

  it('sky period boundaries', () => {
    expect(skyPeriodAt(day, new Date(day.adhan.ashar.getTime() + 60_000))).toBe('ashar');
    expect(skyPeriodAt(day, at('23:00'))).toBe('isya');
  });

  it('switches exactly at each adhan and before subuh is isya', () => {
    expect(skyPeriodAt(day, at('03:00'))).toBe('isya');
    expect(skyPeriodAt(day, day.adhan.subuh)).toBe('subuh');
    expect(skyPeriodAt(day, at('05:18'))).toBe('subuh');
    expect(skyPeriodAt(day, day.adhan.terbit)).toBe('pagi');
    expect(skyPeriodAt(day, day.adhan.dzuhur)).toBe('siang');
    expect(skyPeriodAt(day, day.adhan.ashar)).toBe('ashar');
    expect(skyPeriodAt(day, day.adhan.maghrib)).toBe('maghrib');
    expect(skyPeriodAt(day, day.adhan.isya)).toBe('isya');
  });
});
