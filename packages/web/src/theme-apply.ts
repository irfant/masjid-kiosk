import type { SkyPeriod, Theme } from '@masjid/core';

const SANS = 'system-ui, sans-serif';

/** Theme + sky period → CSS custom properties (ported from the mockup's themeVars). */
export function themeVars(th: Theme, per: SkyPeriod): Record<string, string> {
  const s = th.sky[per];
  const r = th.roles;
  const v: Record<string, string> = {
    '--sky': `linear-gradient(180deg, ${s.gradient[0]} 0%, ${s.gradient[1]} 55%, ${s.gradient[2]} 100%)`,
    '--text': s.text,
    '--muted': s.muted,
    '--tile': s.tile,
    '--tile-border': s.tileBorder,
    '--next-bg': r.next.bg,
    '--next-fg': r.next.fg,
    '--verse-bg': r.verse.bg,
    '--verse-fg': r.verse.fg,
    '--sermon-bg': r.sermon.bg,
    '--sermon-fg': r.sermon.fg,
    '--agenda-bg': r.agenda.bg,
    '--agenda-fg': r.agenda.fg,
    '--ticker-bg': r.ticker.bg,
    '--ticker-fg': r.ticker.fg,
    '--f-display': `'${th.fonts.display}', ${SANS}`,
    '--f-body': `'${th.fonts.body}', ${SANS}`,
    '--f-ar': `'${th.fonts.arabic}', serif`,
    '--r': `${th.shape.radius}px`,
    '--r-hero': `${th.shape.heroRadius}px`,
    '--sun': th.sun.day,
    '--moon': th.sun.night,
  };
  // Optional role colours fall back to the role's foreground.
  v['--verse-accent'] = r.verse.accent ?? r.verse.fg;
  v['--sermon-accent'] = r.sermon.accent ?? r.sermon.fg;
  v['--agenda-accent'] = r.agenda.accent ?? r.agenda.fg;
  v['--chip-bg'] = r.ticker.chipBg ?? r.next.bg;
  v['--chip-fg'] = r.ticker.chipFg ?? r.next.fg;
  return v;
}

export function applyTheme(el: HTMLElement, theme: Theme, period: SkyPeriod): void {
  const v = themeVars(theme, period);
  for (const k in v) el.style.setProperty(k, v[k]!);
  el.dataset.per = period;
}
