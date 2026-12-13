import {
  formatCountdown,
  hijriDate,
  inWindow,
  localDateOf,
  PRAYER_KEYS,
  screenStatus,
  skyPeriodAt,
  type ClockAssessment,
  type Lang,
  type Snapshot,
  type Theme,
} from '@masjid/core';
import defaultTheme from '../../../themes/langit-nusantara.json';
import { applyTheme, patternSvg, sunPosition } from '@masjid/web';
import { prayerName, STR } from './strings';
import { dateLine, dayOf, foldGrid, hhmm, pairBannerHtml, setupHtml, tvHtml, type PairingCode } from './tiles';

export type ScreenInput = {
  snapshot: Snapshot | null;
  screenId: string;
  lang: Lang;
  now: Date;
  clock: ClockAssessment;
  /** From the hub's /api/pairing while it is pending; only used on the setup screen. */
  pairing?: PairingCode | null;
};

/** Used for the setup screen, which has no snapshot and therefore no theme of its own. */
const SETUP_THEME = defaultTheme as Theme;

/**
 * Builds the whole screen. Idempotent: the DOM is rebuilt only when the snapshot
 * version, language or screen id changes, or the mosque-local date rolls over
 * (so the day's prayer times, sermon and agenda refresh at midnight).
 */
export function renderScreen(root: HTMLElement, input: ScreenInput): void {
  const s = input.snapshot;
  const key = s
    ? `${s.version}|${input.lang}|${input.screenId}|${localDateOf(input.now, s.mosque.timezone)}`
    : `setup|${input.lang}|${input.pairing?.code ?? ''}`;
  if (root.dataset.key === key) return;
  delete root.dataset.day;

  if (!s) {
    const p = SETUP_THEME.pattern;
    root.innerHTML = setupHtml(input.lang, patternSvg(p.kind, p.size * 1.2, p.opacity), input.pairing);
    applyTheme(root.firstElementChild as HTMLElement, SETUP_THEME, 'isya');
  } else {
    root.innerHTML = tvHtml(s, input.lang, input.screenId, input.now);
    foldGrid(root.querySelector<HTMLElement>('.tv-grid')!);
  }
  // Recorded only after a successful build, so a build that threw is retried on the next frame.
  root.dataset.key = key;
  tick(root, input);
}

/** m:ss countdown, never negative. */
function mmss(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Shown in place of the clock while it is not trusted. */
const NO_TIME = '--:--';

const setText = (root: HTMLElement, key: string, v: string) => {
  root.querySelectorAll(`[data-t="${key}"]`).forEach((e) => {
    if (e.textContent !== v) e.textContent = v;
  });
};

const setHidden = (el: Element | null, hidden: boolean) => {
  if (el instanceof HTMLElement && el.hidden !== hidden) el.hidden = hidden;
};

/** Per-second update: clock, countdown, labels, highlights, sun, sky, quiet overlay and clock state. */
export function tick(root: HTMLElement, input: ScreenInput): void {
  const { snapshot: s, lang, now, clock } = input;
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
  // An untrusted clock shows no time or date anywhere: a confident wrong clock is what anti-goal 1 forbids.
  const untrusted = clock.state === 'untrusted';

  if (!s) {
    // No snapshot means no mosque timezone yet: show the device's own time.
    setText(root, 'clock', untrusted ? NO_TIME : hhmm(now));
    // The expiry is the cloud's time; with an untrusted device clock the countdown would be a guess.
    const exp = Number(q('[data-t="pcd"]')?.dataset.exp);
    if (exp) setText(root, 'pcd', untrusted ? '' : mmss(exp - now.getTime()));
    return;
  }

  const tz = s.mosque.timezone;
  const today = localDateOf(now, tz);
  const day = dayOf(s, today);

  // Clock and date line.
  setText(root, 'clock', untrusted ? NO_TIME : hhmm(now, tz));
  setText(root, 'sec', untrusted ? '' : String(Math.floor(now.getTime() / 1000) % 60).padStart(2, '0'));
  setHidden(q('.tv-dates'), untrusted);
  const dayKey = `${lang}|${today}`;
  if (root.dataset.day !== dayKey) {
    root.dataset.day = dayKey;
    setText(root, 'date', dateLine(today, lang));
    setText(root, 'hijri', hijriDate(now, tz, s.prayer.hijriOffset, lang).label);
  }

  // Next prayer / iqamah hero.
  const st = screenStatus(s, now);
  const targetDate = localDateOf(st.target, tz);
  if (st.mode !== 'quiet') {
    const tday = dayOf(s, targetDate);
    setText(root, 'phase', (st.mode === 'iqamah' ? STR.untilIqamah : STR.next)[lang]);
    setText(root, 'name', prayerName(st.prayer, tday.isFriday)[lang]);
    setText(root, 'cd', formatCountdown(st.target.getTime() - now.getTime()));
    setText(root, 'adhan', hhmm(tday.adhan[st.prayer], tz));
    setText(root, 'iqt', hhmm(tday.iqamah[st.prayer], tz));
  }

  // Highlights on the times tile and the arc markers. After Isya the next prayer is
  // tomorrow's Subuh, and nothing on today's list is greyed out (as in the mockup).
  const tomorrow = targetDate !== today;
  for (const k of PRAYER_KEYS) {
    const isNext = !untrusted && st.mode !== 'quiet' && k === st.prayer;
    const isPast = !untrusted && !isNext && !tomorrow && day.adhan[k] <= now;
    root.querySelectorAll(`[data-p="${k}"]`).forEach((el) => {
      el.classList.toggle('is-next', isNext);
      el.classList.toggle('is-past', isPast);
    });
  }

  // Sky colours and sun.
  const tv = q('.tv');
  const per = skyPeriodAt(day, now);
  if (tv && tv.dataset.per !== per) applyTheme(tv, s.theme, per);
  const sun = q<SVGGElement>('.arc .sun');
  if (sun) {
    const display = untrusted ? 'none' : '';
    if (sun.style.display !== display) sun.style.display = display;
    const p = sunPosition(day, now);
    sun.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    sun.classList.toggle('moon', p.night);
  }

  // Quiet overlay. With an untrusted clock the quiet window cannot be trusted either.
  const ov = q('.ov');
  const quiet = st.mode === 'quiet' && !untrusted;
  setHidden(ov, !quiet);
  syncVideos(root);
  if (quiet && st.quiet) {
    const title = st.quiet.kind === 'special' && st.quiet.label ? st.quiet.label[lang] : STR.quietTitle[lang];
    const t = q('.ov-t');
    if (t && t.textContent !== title) t.textContent = title;
  }

  // Pairing banner: a hub that has content but is not paired can still be paired from the TV.
  // Never during a quiet period.
  const pb = q('.pair-banner');
  if (pb) {
    const show = !!input.pairing && !quiet;
    const code = show ? input.pairing!.code : '';
    const key = show ? `${lang}|${code}|${input.pairing!.expiresAt}` : '';
    if (pb.dataset.key !== key) {
      pb.dataset.key = key;
      pb.innerHTML = show ? pairBannerHtml(lang, input.pairing!) : '';
    }
    setHidden(pb, !show);
    const exp = Number(pb.querySelector<HTMLElement>('[data-t="pcd"]')?.dataset.exp);
    if (show && exp) setText(root, 'pcd', untrusted ? '' : mmss(exp - now.getTime()));
  }

  // Clock trust: "not set" replaces every prayer time; "not verified" only adds a badge.
  setHidden(q('.clock-banner'), !untrusted);
  setHidden(q('.t-times'), untrusted);
  for (const sel of ['.t-hero .cd', '.t-hero .nm', '.t-hero .meta', '.t-hero .phase']) setHidden(q(sel), untrusted);
  setHidden(q('.clock-badge'), clock.state !== 'unverified');

  // Announcements with a from/until window.
  const ann = q('.t-ann');
  if (ann) {
    const items = [...ann.querySelectorAll<HTMLElement>('[data-ri]')];
    let active = 0;
    for (const it of items) {
      const off = !inWindow({ from: it.dataset.from, until: it.dataset.until }, now);
      it.toggleAttribute('data-off', off);
      if (!off) active++;
    }
    setHidden(ann, active === 0);
    // A tile that has just emptied (or refilled) must not leave an empty row behind.
    const grid = q('.tv-grid');
    if (grid && grid.dataset.annOff !== String(ann.hidden)) {
      grid.dataset.annOff = String(ann.hidden);
      foldGrid(grid);
    }
    const shown = items.find((it) => !it.hidden);
    if (!shown || shown.hasAttribute('data-off')) showNext(items, shown);
  }

  // News with a from/until window: the same check, so an expired item leaves without a republish.
  const ticker = q('.ticker');
  if (ticker) {
    let active = 0;
    for (const it of ticker.querySelectorAll<HTMLElement>('.tk-i')) {
      const on = inWindow({ from: it.dataset.from, until: it.dataset.until }, now);
      setHidden(it, !on);
      if (on) active++;
    }
    const none = active === 0;
    setHidden(ticker, none);
    q('.tv')?.classList.toggle('no-ticker', none);
  }
}

/** Hides `current` and shows the next item that is not switched off. */
function showNext(items: HTMLElement[], current: HTMLElement | undefined): void {
  const live = items.filter((it) => !it.hasAttribute('data-off'));
  const i = current ? items.indexOf(current) : -1;
  const next = items.slice(i + 1).find((it) => live.includes(it)) ?? live[0];
  for (const it of items) setHidden(it, it !== next);
}

/** Advances the verse and announcement rotations (every 9 s). */
export function rotate(root: HTMLElement): void {
  root.querySelectorAll('[data-rot]').forEach((c) => {
    const items = [...c.querySelectorAll<HTMLElement>(':scope > [data-ri]')];
    if (items.length > 1) showNext(items, items.find((it) => !it.hidden));
  });
}

/** Cross-fades to the next photo (every 7 s), loads the one after it and releases the rest. */
export function nextPhoto(root: HTMLElement): void {
  root.querySelectorAll('[data-photos]').forEach((c) => {
    const figs = [...c.querySelectorAll<HTMLElement>('.photo')];
    const n = figs.length;
    if (n < 2) return;
    const i = (figs.findIndex((f) => f.classList.contains('on')) + 1) % n;
    figs.forEach((f, j) => {
      f.classList.toggle('on', j === i);
      const img = f.querySelector('img');
      if (!img) return;
      // Keep the one fading out, the current one and the next one; drop every other decoded image.
      const keep = j === i || j === (i + 1) % n || j === (i - 1 + n) % n;
      if (keep && !img.getAttribute('src') && img.dataset.src) img.src = img.dataset.src;
      if (!keep && img.hasAttribute('src')) img.removeAttribute('src');
    });
  });
  syncVideos(root);
}

/**
 * Only the current slide's video holds a src and plays, muted; every other video is paused and
 * emptied so the decoder memory is freed. During a quiet period (overlay up) it is paused.
 */
function syncVideos(root: HTMLElement): void {
  const videos = root.querySelectorAll<HTMLVideoElement>('.photo video');
  if (!videos.length) return;
  const quiet = root.querySelector<HTMLElement>('.ov')?.hidden === false;
  videos.forEach((v) => {
    if (v.closest('.photo')?.classList.contains('on')) {
      if (!v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src;
      v.muted = true;
      if (quiet) {
        if (!v.paused) v.pause();
      } else if (v.paused) {
        v.play()?.catch(() => {});
      }
    } else if (v.hasAttribute('src')) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
  });
}
