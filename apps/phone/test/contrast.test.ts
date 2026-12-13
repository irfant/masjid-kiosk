import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, type Theme } from '@masjid/core';

const names = ['langit-nusantara', 'teduh', 'ramadan'];
const load = (n: string): Theme => JSON.parse(readFileSync(new URL(`../../../themes/${n}.json`, import.meta.url), 'utf8'));
const CSS = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

/** `rgba` over the opaque mid-sky colour, as core's own contrast check composites. */
function flat(c: string, base: string): string {
  const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?/);
  if (!m) return c;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  const b = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  const out = [1, 2, 3].map((i, k) => Math.round(Number(m[i]) * a + b[k]! * (1 - a)));
  return '#' + out.map((v) => v.toString(16).padStart(2, '0')).join('');
}

describe('phone contrast', () => {
  it('hero text on the next role is at least 3:1 (large text) in every theme and period', () => {
    for (const n of names) {
      const t = load(n);
      for (const [period, p] of Object.entries(t.sky)) {
        const next = flat(t.roles.next.bg, p.gradient[1]);
        expect(contrastRatio(t.roles.next.fg, next), `${n}.${period} next large text`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the highlighted ayah (verse colours) is at least 4.5:1 in every theme and sky period, and nothing on it sets its own colour', () => {
    for (const n of names) {
      const t = load(n);
      for (const [period, p] of Object.entries(t.sky)) {
        const bg = flat(t.roles.verse.bg, p.gradient[1]);
        expect(contrastRatio(t.roles.verse.fg, bg), `${n}.${period} highlighted ayah`).toBeGreaterThanOrEqual(4.5);
      }
    }
    const rules = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!] as const);
    const on = rules.find(([sel]) => sel === '.ayah[aria-current="true"]')![1];
    expect(on).toMatch(/background:\s*var\(--verse-bg\)/);
    expect(on).toMatch(/color:\s*var\(--verse-fg\)/);
    // Inside it the number, translation and play button inherit that colour.
    for (const sel of ['.ay-no', '.ayah .tr', '.ay-play']) {
      const body = rules.filter(([s]) => s === sel).map(([, b]) => b).join(';');
      expect(body, sel).not.toMatch(/(^|[;\s])color:\s*var\(--(?!verse-fg)/);
    }
    expect(rules.find(([sel]) => sel === '.ay-play')![1]).toMatch(/color:\s*inherit/);
  });

  it('the next role (only guaranteed 3:1 by core) carries large text only', () => {
    const rule = (sel: string) => CSS.split('\n').find((l) => l.trimStart().startsWith(`${sel} {`))!;
    // Small text never sits on next-bg; the active strip cell and tab are marked with the theme text colour (4.5:1 on the tile).
    for (const sel of ['.pt.on', '.tabs a[aria-current]', '.btn']) expect(rule(sel), sel).not.toMatch(/var\(--next-fg\)/);
  });

  it('every text element on the hero (next-bg) is large text after the cascade', () => {
    // Rules in file order as [selectors, declarations].
    const rules = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map(
      (m) => [m[1]!.split(',').map((x) => x.trim()), m[2]!] as const,
    );
    /** Effective size (px) and weight of `.hero <cls>`: the last rule naming it, else the plain `<cls>` rule. */
    const effective = (cls: string) => {
      const hits = (sel: string) => rules.filter(([sels]) => sels.includes(sel));
      const chain = [...hits(cls), ...hits(`.hero ${cls}`)]; // later, more specific rules override
      let px = 16;
      let weight = 400;
      for (const [, body] of chain) {
        const size = body.match(/font-size:\s*([\d.]+)rem/) ?? body.match(/font:\s*(?:\d+\s+)?([\d.]+)rem/);
        const w = body.match(/font-weight:\s*(\d+)/) ?? body.match(/font:\s*(\d+)\s/);
        if (size) px = Number(size[1]) * 16;
        if (w) weight = Number(w[1]);
      }
      return { px, weight };
    };
    for (const cls of ['.lbl', '.cd', 'h2', '.big', '.iq']) {
      const { px, weight } = effective(cls);
      const large = px >= 24 || (px >= 18.66 && weight >= 700);
      expect(large, `.hero ${cls}: ${px}px, weight ${weight}`).toBe(true);
    }
  });

  it('labels and banners use full-strength theme text (no opacity), so core text-on-tile (4.5:1) applies', () => {
    for (const sel of ['.lbl', '.stale', '.pt .n', '.card .ref', '.notice', '.photo figcaption', '.mb-title', '.mb-time', '.rec', '.captive', '.more']) {
      const rule = CSS.split('\n').find((l) => l.trimStart().startsWith(`${sel} {`));
      expect(rule, sel).toBeDefined();
      expect(rule, sel).not.toMatch(/opacity/);
    }
  });

  it('small text is at least 1rem', () => {
    for (const sel of ['.lbl', '.stale', '.pt .n', '.card .ref', '.pt .t', '.notice', '.photo figcaption', '.mb-title', '.mb-time']) {
      const rule = CSS.split('\n').find((l) => l.trimStart().startsWith(`${sel} {`))!;
      const m = rule.match(/font-size:\s*([\d.]+)rem/);
      if (m) expect(Number(m[1]), sel).toBeGreaterThanOrEqual(1);
    }
  });
});
