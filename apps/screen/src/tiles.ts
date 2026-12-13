import {
  announcedTo,
  computeDay,
  inWindow,
  dtf,
  imsakOf,
  isRamadan,
  localDateOf,
  PRAYER_KEYS,
  type DaySchedule,
  type Lang,
  type Snapshot,
} from '@masjid/core';
import { apiUrl, arcSvg, esc, patternSvg, STAR_LOGO } from '@masjid/web';
import { prayerName, STR, WEEKDAYS, WEEKDAYS_SHORT } from './strings';

// ---------- formatting ----------

export const LOCALE: Record<Lang, string> = { id: 'id-ID', en: 'en-GB' };

/** HH:MM on the mosque's wall clock (`tz` undefined = the device's own zone). */
export const hhmm = (d: Date, tz?: string) =>
  dtf('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(d);

/** Weekday (0 = Sunday) of a YYYY-MM-DD local date. */
export const weekdayOf = (localDate: string) => new Date(`${localDate}T12:00:00Z`).getUTCDay();

/** "Ahad, 22 November 2026" / "Sunday 22 November 2026". */
export function dateLine(localDate: string, lang: Lang): string {
  const dmy = dtf(LOCALE[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${localDate}T12:00:00Z`),
  );
  const wd = WEEKDAYS[lang][weekdayOf(localDate)];
  return lang === 'id' ? `${wd}, ${dmy}` : `${wd} ${dmy}`;
}

// ---------- day schedules ----------

/** computeDay, which core memoises per snapshot object and date. */
export const dayOf = (s: Snapshot, localDate: string): DaySchedule => computeDay(s, localDate);

// ---------- pieces ----------

const pat = (s: Snapshot, scale = 1, opacity?: number) =>
  patternSvg(s.theme.pattern.kind, s.theme.pattern.size * scale, opacity ?? s.theme.pattern.opacity);

const SILENT_ICON =
  '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="18" rx="2"/><path d="M4 4l16 16"/></svg>';
const CLOCK_ICON =
  '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

const media = (file: string) => apiUrl(`/media/${encodeURIComponent(file)}`);

function logo(s: Snapshot): string {
  return s.mosque.logo ? `<img class="logo" src="${media(s.mosque.logo)}" alt="">` : STAR_LOGO;
}

type Ctx = { s: Snapshot; lang: Lang; screenId: string; today: string; now: Date };

function heroTile(c: Ctx): string {
  return `<section class="tile t-hero">
    <div class="arcwrap"><span class="pill phase" data-t="phase"></span>${arcSvg(dayOf(c.s, c.today))}</div>
    <div class="row"><div class="nm" data-t="name"></div><div class="cd num" data-t="cd"></div></div>
    <div class="meta"><span>${STR.adhan[c.lang]} <b class="num" data-t="adhan"></b></span><span>${STR.iqamah[c.lang]} <b class="num" data-t="iqt"></b></span></div>
  </section>`;
}

function photoTile(c: Ctx): string {
  const photos = c.s.content.photos;
  if (!photos.length) return '';
  // Only the first two images get a src now; nextPhoto() loads each one just before it shows and
  // releases it after, so the 1 GB device never holds every decoded photo at once. A video gets
  // its src only while it is the current slide (render.ts syncVideos).
  const figs = photos.map((p, i) => {
    const alt = esc(`${p.name}, ${p.place[c.lang]}`);
    const el =
      p.kind === 'video'
        ? `<video muted loop playsinline preload="none" data-src="${media(p.file)}" aria-label="${alt}"></video>`
        : `<img ${i < 2 ? `src="${media(p.file)}"` : ''} data-src="${media(p.file)}" alt="${alt}">`;
    return `<figure class="photo${i === 0 ? ' on' : ''}">${el}<figcaption><b class="clamp-1">${esc(p.name)}</b><span>${esc(p.place[c.lang])}</span><small>${STR.photo[c.lang]}: ${esc(p.credit)}, ${esc(p.licence)}</small></figcaption></figure>`;
  });
  return `<section class="tile t-photo"><div class="photos" data-photos>${figs.join('')}</div></section>`;
}

function verseTile(c: Ctx): string {
  const quotes = c.s.content.quotes;
  if (!quotes.length) return '';
  const items = quotes.map(
    (v, i) =>
      `<div data-ri${i ? ' hidden' : ''}><div class="lbl">${(v.kind === 'verse' ? STR.verse : STR.hadith)[c.lang]}</div><div class="ar clamp-3" lang="ar">${esc(v.ar)}</div><div class="tr clamp-5">${esc(v.text[c.lang])}</div><div class="ref clamp-1">${esc(v.ref[c.lang])}</div></div>`,
  );
  return `<section class="tile t-verse" data-rot>${items.join('')}</section>`;
}

function timesTile(c: Ctx): string {
  const day = dayOf(c.s, c.today);
  // Ramadan: Imsak sits on top of the Subuh cell. A seventh column does not fit: six 52 px times
  // already take 129 of each 141 px column (measured at 1920 x 1080).
  const imsak = isRamadan(c.today, day.tz, c.s.prayer.hijriOffset)
    ? `<span class="im num" data-x="imsak">${STR.imsak[c.lang]} <b>${hhmm(imsakOf(day), day.tz)}</b></span>`
    : '';
  const pts = PRAYER_KEYS.map((k) => {
    const iq = k === 'terbit' ? '&nbsp;' : `${STR.iqamah[c.lang]} ${hhmm(day.iqamah[k], day.tz)}`;
    return `<div class="pt" data-p="${k}">${k === 'subuh' ? imsak : ''}<span class="n">${prayerName(k, day.isFriday)[c.lang]}</span><span class="t num">${hhmm(day.adhan[k], day.tz)}</span><span class="i num">${iq}</span></div>`;
  });
  return `<section class="tile t-times">${pts.join('')}</section>
    <section class="tile clock-banner" hidden>${CLOCK_ICON}<span>${STR.clockNotSet[c.lang]}</span></section>`;
}

/** The window as data attributes, so `tick` can re-evaluate it with core's inWindow. */
export const windowAttrs = (w: { from?: string | undefined; until?: string | undefined }) =>
  `${w.from ? ` data-from="${esc(w.from)}"` : ''}${w.until ? ` data-until="${esc(w.until)}"` : ''}`;

function annTile(c: Ctx): string {
  const anns = c.s.content.announcements.filter((a) => announcedTo(a, c.screenId));
  if (!anns.length) return '';
  const items = anns.map((a) => {
    return `<div class="clamp-2" data-ri hidden${windowAttrs(a)}>${esc(a.text[c.lang])}</div>`;
  });
  return `<section class="tile t-ann">${pat(c.s, 0.75, 0.22)}<span class="lbl">${STR.announcement[c.lang]}</span><div class="ann-rot" data-rot>${items.join('')}</div></section>`;
}

function sermonTile(c: Ctx): string {
  const sm = c.s.content.sermon;
  if (!sm || sm.date < c.today) return '';
  const d = new Date(`${sm.date}T12:00:00Z`);
  const dm = dtf(LOCALE[c.lang], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
  const wd = WEEKDAYS[c.lang][d.getUTCDay()];
  const when = `${wd}${c.lang === 'id' ? ',' : ''} ${dm}, ${c.s.jumuah.time}`;
  return `<section class="tile t-sermon"><div class="lbl">${STR.friday[c.lang]}</div><div class="when">${esc(when)}</div><div class="ttl clamp-3">${esc(sm.title[c.lang])}</div><div class="who">${STR.khatib[c.lang]}: ${esc(sm.khatib)}<br>${STR.imam[c.lang]}: ${esc(sm.imam)}</div></section>`;
}

type AgendaItem = { d: string; t: string; s: string };

function agendaItems(c: Ctx): AgendaItem[] {
  const wd = weekdayOf(c.today);
  const classes = [...c.s.content.classes]
    .sort((a, b) => ((a.day - wd + 7) % 7) - ((b.day - wd + 7) % 7))
    .map((k) => ({ d: `${WEEKDAYS[c.lang][k.day]}<br>${esc(k.slot[c.lang])}`, t: k.title[c.lang], s: k.teacher }));
  const tz = c.s.mosque.timezone;
  const events = c.s.content.events
    .map((e) => ({ e, at: new Date(e.start) }))
    .filter(({ at }) => localDateOf(at, tz) >= c.today)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(({ e, at }) => {
      const day = WEEKDAYS_SHORT[c.lang][weekdayOf(localDateOf(at, tz))];
      const dm = dtf(LOCALE[c.lang], { day: 'numeric', month: 'short', timeZone: tz }).format(at);
      return { d: `${day}<br>${esc(dm)}`, t: e.title[c.lang], s: `${hhmm(at, tz)}, ${e.place[c.lang]}` };
    });
  // As in the mockup: two classes, then events, four rows at most.
  const items = [...classes.slice(0, 2), ...events].slice(0, 4);
  return items.length < 4 ? [...items, ...classes.slice(2)].slice(0, 4) : items;
}

function agendaTile(c: Ctx): string {
  const items = agendaItems(c);
  if (!items.length) return '';
  const rows = items.map(
    (a) => `<div class="ag"><div class="d">${a.d}</div><div class="x"><span class="clamp-2">${esc(a.t)}</span><small class="clamp-1">${esc(a.s)}</small></div></div>`,
  );
  return `<section class="tile t-agenda"><div class="lbl">${STR.agenda[c.lang]}</div>${rows.join('')}</section>`;
}

function tickerHtml(c: Ctx): string {
  // Items still to come stay in the DOM; `tick` shows and hides them by their window.
  const news = c.s.content.news.filter((n) => !n.until || c.now.getTime() < Date.parse(n.until));
  if (!news.length) return '';
  const run = news
    .map((n) => `<span class="tk-i"${windowAttrs(n)}${inWindow(n, c.now) ? '' : ' hidden'}><span>${esc(n.text[c.lang])}</span><span class="tk-sep" lang="ar">۞</span></span>`)
    .join('');
  const none = news.every((n) => !inWindow(n, c.now));
  return `<div class="ticker"${none ? ' hidden' : ''}><span class="chip">${STR.news[c.lang]}</span><div class="tk-track"><span>${run}</span><span aria-hidden="true">${run}</span></div></div>`;
}

// ---------- screens ----------

export function tvHtml(s: Snapshot, lang: Lang, screenId: string, now: Date): string {
  const c: Ctx = { s, lang, screenId, now, today: localDateOf(now, s.mosque.timezone) };
  const ticker = tickerHtml(c);
  return `<div class="tv k${ticker && !ticker.startsWith('<div class="ticker" hidden') ? '' : ' no-ticker'}">
    ${pat(s)}
    <header class="tv-head">
      <div class="brand">${logo(s)}<div class="brand-t"><div class="m-name clamp-1">${esc(s.mosque.name)}</div><div class="m-place clamp-1">${esc(s.mosque.place)}</div></div></div>
      <div class="tv-clock"><span class="clock-badge" hidden>${STR.clockUnverified[lang]}</span><div class="tv-dates"><span data-t="date"></span><span data-t="hijri"></span></div><div class="tv-time num"><span data-t="clock"></span><small data-t="sec"></small></div></div>
    </header>
    <div class="tv-grid">${heroTile(c)}${photoTile(c)}${verseTile(c)}${timesTile(c)}${annTile(c)}${sermonTile(c)}${agendaTile(c)}</div>
    ${ticker}
    <aside class="pair-banner" hidden></aside>
    <div class="ov" hidden>${pat(s, 1.2)}${SILENT_ICON}<div class="ov-t"></div><div class="ov-s">${STR.quietSubtitle[lang]}</div></div>
  </div>`;
}

/** A pairing code waiting to be entered in the dashboard (from the hub's /api/pairing). */
export type PairingCode = { code: string; expiresAt: string };

export function setupHtml(lang: Lang, pattern: string, pairing?: PairingCode | null): string {
  const body = pairing
    ? `<div class="setup-s">${STR.pairingCode[lang]}</div><div class="setup-code num" aria-label="${esc(pairing.code.split('').join(' '))}">${esc(pairing.code)}</div><div class="setup-cd num" data-t="pcd" data-exp="${Date.parse(pairing.expiresAt)}"></div><div class="setup-s">${STR.pairingHint[lang]}</div>`
    : `<div class="setup-s">${STR.setupBody[lang]}</div>`;
  return `<div class="tv k setup">${pattern}<div class="setup-box">${STAR_LOGO}<div class="setup-time num" data-t="clock"></div><div class="setup-t">${STR.setupTitle[lang]}</div>${body}</div></div>`;
}

const span = (el: HTMLElement | null, col: string, row?: string) => {
  if (!el) return;
  el.style.gridColumn = col;
  if (row) el.style.gridRow = row;
};

/** Lets the remaining tiles take the space of tiles that have no content. */
export function foldGrid(grid: HTMLElement): void {
  const q = (sel: string) => grid.querySelector<HTMLElement>(sel);
  // Start from the stylesheet's layout so this can run again when a tile appears or disappears.
  for (const el of grid.children) {
    if (el instanceof HTMLElement) {
      el.style.gridColumn = '';
      el.style.gridRow = '';
    }
  }
  const ann = q('.t-ann');
  const hasAnn = !!ann && !ann.hidden;
  const right = ['.t-photo', '.t-verse', '.t-sermon', '.t-agenda'].map(q).filter((e): e is HTMLElement => !!e);
  if (right.length === 0) {
    for (const sel of ['.t-hero', '.t-times', '.clock-banner', '.t-ann']) span(q(sel), '1 / 13');
  } else if (right.length === 1) {
    span(right[0]!, '7 / 13', '1 / 7');
  } else if (right.length === 2) {
    span(right[0]!, '7 / 13', '1 / 4');
    span(right[1]!, '7 / 13', '4 / 7');
  } else if (right.length === 3) {
    const top = right.filter((e) => e.matches('.t-photo, .t-verse'));
    const bottom = right.filter((e) => e.matches('.t-sermon, .t-agenda'));
    if (top.length === 1) span(top[0]!, '7 / 13');
    if (bottom.length === 1) span(bottom[0]!, '7 / 13');
  }
  if (!hasAnn) {
    span(q('.t-times'), q('.t-times')?.style.gridColumn || '1 / 7', '4 / 7');
    span(q('.clock-banner'), q('.clock-banner')?.style.gridColumn || '1 / 7', '4 / 7');
  }
}

/** Inner HTML of the small pairing banner shown over normal content on a hub that is not paired. */
export function pairBannerHtml(lang: Lang, p: PairingCode): string {
  return `<div class="pb-l">${STR.pairingCode[lang]}</div><div class="pb-c num">${esc(p.code)}</div><div class="pb-cd num" data-t="pcd" data-exp="${Date.parse(p.expiresAt)}"></div><div class="pb-h">${STR.pairingHint[lang]}</div>`;
}
