import {
  computeDay,
  dtf,
  localDateOf,
  PRAYER_KEYS,
  screenStatus,
  inWindow,
  visibleNews,
  type DaySchedule,
  type Lang,
  type Snapshot,
} from '@masjid/core';
import { esc } from '@masjid/web';
import { hasTimes, type ClockState } from '../clock';
import { lt, prayerName, t } from '../strings';
import { LOCALE, view } from './util';

/**
 * Mosque-wide announcements inside their window. The phone has no screen key of its own (any key it
 * invented could match a screen the mosque creates), so a targeted announcement never shows here.
 */
export function phoneAnnouncements(s: Snapshot, now: Date) {
  return s.content.announcements.filter((a) => a.screens === 'all' && inWindow(a, now));
}

export const hhmm = (d: Date, tz?: string) =>
  dtf('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(d);

/** "1 j 20 m" / "20 m": whole minutes, rounded up, never negative. */
function until(ms: number, lang: Lang): string {
  const total = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hs = t('hourShort', lang);
  const ms_ = t('minuteShort', lang);
  return `${t('inTime', lang)} ${h ? `${h} ${hs} ` : ''}${m} ${ms_}`;
}

/**
 * The hero for the hub's clock state. Only a clock the hub vouches for (or flags as unverified) may
 * put a prayer time on the page; otherwise the card says why there is none.
 */
export function hero(s: Snapshot, day: DaySchedule, lang: Lang, now: Date, clock: ClockState): string {
  if (clock === 'untrusted' || clock === 'pending') {
    const msg = t(clock === 'untrusted' ? 'clockNotSet' : 'clockWaiting', lang);
    return `<section class="card hero"><h2>${esc(msg)}</h2></section>`;
  }
  const st = screenStatus(s, now);
  const label = st.mode === 'next' ? 'next' : st.mode === 'iqamah' ? 'iqamahIn' : 'inPrayer';
  const name = esc(prayerName(st.prayer, day.isFriday, lang));
  const when =
    st.mode === 'quiet'
      ? ''
      : `<div class="when"><span class="num big">${hhmm(st.target, day.tz)}</span> <span class="cd">${until(st.target.getTime() - now.getTime(), lang)}</span></div>`;
  const iqamah = st.mode === 'next' ? `<div class="iq">${t('iqamahAt', lang)} <span class="num">${hhmm(day.iqamah[st.prayer], day.tz)}</span></div>` : '';
  return `<section class="card hero" aria-live="off"><div class="lbl">${t(label, lang)}</div><h2>${name}</h2>${when}${iqamah}</section>`;
}

/** The hero alone, for the countdown's periodic refresh. */
export const heroSection = (s: Snapshot, now: Date, lang: Lang, clock: ClockState): string =>
  hero(s, computeDay(s, localDateOf(now, s.mosque.timezone)), lang, now, clock);

export function strip(day: DaySchedule, lang: Lang, active: string): string {
  const cells = PRAYER_KEYS.map((k) => {
    const on = k === active ? ' on' : '';
    return `<li class="pt${on}"><span class="n">${esc(prayerName(k, day.isFriday, lang))}</span><span class="t num">${hhmm(day.adhan[k], day.tz)}</span></li>`;
  });
  return `<ul class="strip" aria-label="${t('prayerTimes', lang)}">${cells.join('')}</ul>`;
}

const ICON = {
  quran: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M8 7h7"/>',
  classes: '<path d="M3 8l9-4 9 4-9 4z"/><path d="M7 10v5c2 2 8 2 10 0v-5"/>',
  audio: '<path d="M12 3v11"/><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  gallery: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>',
};
const ic = (p: string) =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

/** Entry points to the other pages; ones with no content in the snapshot are left out. */
export function bento(s: Snapshot, lang: Lang): string {
  const c = s.content;
  const items: [string, string, string, boolean][] = [
    ['#/quran', ic(ICON.quran), t('quran', lang), true],
    ['#/classes', ic(ICON.classes), t('classes', lang), c.classes.length > 0],
    ['#/audio', ic(ICON.audio), t('recordings', lang), c.audio.length > 0],
    ['#/gallery', ic(ICON.gallery), t('gallery', lang), c.photos.some((p) => p.kind === 'image')],
    ['#/video', ic(ICON.video), t('video', lang), c.photos.some((p) => p.kind === 'video' && p.phone)],
  ];
  const tiles = items.filter((i) => i[3]).map(([href, icon, label]) => `<a class="tile" href="${href}">${icon}<span>${esc(label)}</span></a>`);
  return `<nav class="bento">${tiles.join('')}</nav>`;
}

/** `seed` in [0, 1) picks the verse, so each visit (page load) can show a different one. */
export function cards(s: Snapshot, lang: Lang, now: Date, seed = 0): string {
  const out: string[] = [];
  const today = localDateOf(now, s.mosque.timezone);

  const quotes = s.content.quotes;
  const q = quotes[Math.min(quotes.length - 1, Math.floor(seed * quotes.length))];
  if (q) {
    out.push(
      `<section class="card verse"><div class="lbl">${t(q.kind === 'verse' ? 'verse' : 'hadith', lang)}</div><p class="ar" lang="ar" dir="rtl">${esc(q.ar)}</p><p>${esc(lt(q.text, lang))}</p><p class="ref">${esc(lt(q.ref, lang))}</p></section>`,
    );
  }

  const sm = s.content.sermon;
  if (sm && sm.date >= today) {
    const d = new Date(`${sm.date}T12:00:00Z`);
    const dm = dtf(LOCALE[lang], { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d);
    out.push(
      `<section class="card sermon"><div class="lbl">${t('sermon', lang)}</div><p class="when">${esc(dm)}, ${esc(s.jumuah.time)}</p><h3>${esc(lt(sm.title, lang))}</h3><p>${t('khatib', lang)}: ${esc(sm.khatib)}<br>${t('imam', lang)}: ${esc(sm.imam)}</p></section>`,
    );
  }

  const events = s.content.events
    .filter((e) => Date.parse(e.start) >= now.getTime())
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .slice(0, 3);
  if (events.length) {
    const rows = events.map((e) => {
      const when = dtf(LOCALE[lang], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: s.mosque.timezone }).format(new Date(e.start));
      return `<li><span class="num">${esc(when)}</span> <b>${esc(lt(e.title, lang))}</b>, ${esc(lt(e.place, lang))}</li>`;
    });
    out.push(`<section class="card agenda"><div class="lbl">${t('agenda', lang)}</div><ul>${rows.join('')}</ul><a class="more" href="#/agenda">${t('seeAll', lang)}</a></section>`);
  }

  for (const a of phoneAnnouncements(s, now)) {
    out.push(`<section class="card ann"><div class="lbl">${t('announcement', lang)}</div><p>${esc(lt(a.text, lang))}</p></section>`);
  }
  const news = visibleNews(s, now);
  if (news.length) {
    out.push(`<section class="card news"><div class="lbl">${t('news', lang)}</div><ul>${news.map((n) => `<li>${esc(lt(n, lang))}</li>`).join('')}</ul></section>`);
  }
  return out.join('');
}

/** An iOS captive-network sheet, an Android sign-in page, or an Android WebView: audio may stop there. */
export const isCaptiveSheet = (ua: string): boolean => /CaptiveNetworkSupport|CaptivePortalLogin/i.test(ua) || (/Android/.test(ua) && /; wv\)/.test(ua));

function captiveHint(lang: Lang): string {
  return `<section class="card captive"><div class="lbl">${t('captiveTitle', lang)}</div><p>${t('captiveBody', lang)}</p><p class="num"><b>http://masjid.local/m/</b><br><b>http://10.80.0.1/m/</b></p></section>`;
}

/**
 * The Beranda view. `clock` is what the hub says about its own clock, and `now` is the hub's time
 * (never the phone's). `seed` in [0, 1) picks the verse for this visit.
 */
export function renderHome(s: Snapshot, now: Date, lang: Lang, clock: ClockState, seed = 0): HTMLElement {
  const day = computeDay(s, localDateOf(now, s.mosque.timezone));
  const timed = hasTimes(clock);
  const badge = clock === 'unverified' ? `<p class="stale">${t('clockUnverified', lang)}</p>` : '';
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const html =
    (isCaptiveSheet(ua) ? captiveHint(lang) : '') +
    hero(s, day, lang, now, clock) +
    badge +
    (timed ? strip(day, lang, screenStatus(s, now).prayer) : '') +
    bento(s, lang) +
    cards(s, lang, now, seed) +
    `<a class="more" href="#/about">${t('aboutLink', lang)}</a>`;
  return view(html);
}
