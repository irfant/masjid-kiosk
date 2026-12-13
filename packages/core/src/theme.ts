import { z } from 'zod';
import type { DaySchedule } from './prayer';

export const BUNDLED_FONTS = [
  'Bricolage Grotesque',
  'Plus Jakarta Sans',
  'Marcellus',
  'Figtree',
  'Noto Naskh Arabic',
  'Amiri',
] as const;

const font = z.enum(BUNDLED_FONTS);

const HEX = /^#[0-9a-fA-F]{6}$/;
const RGBA = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+|1\.0+)\s*)?\)$/;
const colour = z.string().refine((s) => HEX.test(s) || RGBA.test(s), 'expected #rrggbb or rgba()');
const hex = z.string().regex(HEX, 'expected #rrggbb');

const period = z.object({
  gradient: z.tuple([hex, hex, hex]),
  text: colour,
  muted: colour,
  tile: colour,
  tileBorder: colour,
});

const role = z.object({
  bg: colour,
  fg: colour,
  accent: colour.optional(),
  chipBg: colour.optional(),
  chipFg: colour.optional(),
});

export const ThemeSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  fonts: z.object({ display: font, body: font, arabic: font }),
  sky: z.object({
    subuh: period,
    pagi: period,
    siang: period,
    ashar: period,
    maghrib: period,
    isya: period,
  }),
  roles: z.object({ next: role, verse: role, sermon: role, agenda: role, ticker: role }),
  pattern: z.object({
    kind: z.enum(['star8', 'hex6']),
    size: z.number().positive(),
    opacity: z.number().min(0).max(1),
  }),
  shape: z.object({ radius: z.number().min(0), heroRadius: z.number().min(0) }),
  sun: z.object({ day: colour, night: colour }),
});

export type Theme = z.infer<typeof ThemeSchema>;
export type SkyPeriod = keyof Theme['sky'];

/** Sky period for an instant: isya before subuh and from isya onwards. */
export function skyPeriodAt(day: DaySchedule, now: Date): SkyPeriod {
  const t = now.getTime();
  const a = day.adhan;
  if (t < a.subuh.getTime() || t >= a.isya.getTime()) return 'isya';
  if (t < a.terbit.getTime()) return 'subuh';
  if (t < a.dzuhur.getTime()) return 'pagi';
  if (t < a.ashar.getTime()) return 'siang';
  if (t < a.maghrib.getTime()) return 'ashar';
  return 'maghrib';
}

type Rgba = [number, number, number, number];

function parseColour(c: string): Rgba {
  if (HEX.test(c)) {
    return [
      parseInt(c.slice(1, 3), 16),
      parseInt(c.slice(3, 5), 16),
      parseInt(c.slice(5, 7), 16),
      1,
    ];
  }
  const m = c.match(/^rgba?\(([^)]*)\)$/);
  if (!m) throw new Error(`unsupported colour: ${c}`);
  const p = m[1]!.split(',').map((x) => Number(x.trim()));
  return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3];
  return [
    top[0] * a + bottom[0] * (1 - a),
    top[1] * a + bottom[1] * (1 - a),
    top[2] * a + bottom[2] * (1 - a),
    1,
  ];
}

function luminance([r, g, b]: Rgba): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG 2.1 contrast ratio. A translucent fg is composited over bg; bg is treated as opaque. */
export function contrastRatio(fg: string, bg: string): number {
  const b = parseColour(bg);
  const bgOpaque: Rgba = [b[0], b[1], b[2], 1];
  const f = over(parseColour(fg), bgOpaque);
  const l1 = luminance(f);
  const l2 = luminance(bgOpaque);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

function toHex(c: Rgba): string {
  return '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** Composites `c` over the opaque `base` and returns #rrggbb. */
function flatten(c: string, base: string): string {
  return toHex(over(parseColour(c), parseColour(base)));
}

const round = (n: number) => String(Math.round(n * 10) / 10);

export function checkThemeContrast(t: Theme): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  const check = (name: string, ratio: number, min: number) => {
    // Floor to one decimal so a failing 2.96 never reads as "3 < 3".
    if (ratio < min) failures.push(`${name} ${Math.floor(ratio * 10) / 10} < ${min}`);
  };

  for (const [name, p] of Object.entries(t.sky)) {
    const mid = p.gradient[1];
    const tile = flatten(p.tile, mid);
    check(`sky.${name}.text-on-tile`, contrastRatio(p.text, tile), 4.5);
    check(`sky.${name}.text-on-sky`, contrastRatio(p.text, mid), 3);
    check(`sky.${name}.muted-on-tile`, contrastRatio(p.muted, tile), 3);
  }

  for (const [name, r] of Object.entries(t.roles)) {
    const min = name === 'next' ? 3 : 4.5;
    for (const [period, p] of Object.entries(t.sky)) {
      const bg = flatten(r.bg, p.gradient[1]);
      const ratio = contrastRatio(r.fg, bg);
      const translucent = parseColour(r.bg)[3] < 1;
      check(translucent ? `roles.${name}@${period}` : `roles.${name}`, ratio, min);
      const at = (label: string) => (translucent ? `roles.${name}.${label}@${period}` : `roles.${name}.${label}`);
      if (r.accent) check(at('accent'), contrastRatio(r.accent, bg), 3);
      if (name === 'ticker' && r.chipBg && r.chipFg) {
        if (period === 'subuh') check('roles.ticker.chip', contrastRatio(r.chipFg, r.chipBg), 3);
        check(at('chip-on-ticker'), contrastRatio(r.chipBg, bg), 3);
      }
      if (!translucent) break; // opaque background is the same in every period
    }
  }

  return { ok: failures.length === 0, failures };
}
