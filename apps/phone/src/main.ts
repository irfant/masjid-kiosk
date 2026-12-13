import { computeDay, localDateOf, skyPeriodAt, type Lang, type Snapshot, type Theme } from '@masjid/core';
import { applyTheme, apiUrl, esc, STAR_LOGO } from '@masjid/web';
import defaultTheme from '../../../themes/langit-nusantara.json';
import { clockState, hubNow, syncTime } from './clock';
import { cachedSnapshot, loadQuranIndex, loadReciter, loadSnapshot, loadSurah, snapshotTime } from './data';
import { AudioPlayer } from './player';
import { Recitation } from './recitation';
import { route, type Route } from './router';
import { getLang, setLang, t, type StringKey } from './strings';
import { renderAbout, type AboutData } from './views/about';
import { renderAgenda } from './views/agenda';
import { renderAudio } from './views/audio';
import type { DisposableView } from './views/util';
import { renderClasses } from './views/classes';
import { renderGallery } from './views/gallery';
import { heroSection, hhmm, renderHome } from './views/home';
import { renderQuranList } from './views/quran-list';
import { getFontSize, getLastRead, getTranslation, renderSurah } from './views/quran-surah';
import { renderVideo } from './views/video';
import type { SurahFile } from '@masjid/quran';

const root = document.getElementById('app')!;
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

let snapshot: Snapshot | null = null;
let stale = false;
let lang: Lang = getLang();
let current: Route = route(location.hash);
/** Where in [0, 1) this visit picks its verse from. */
const visitSeed = Math.random();
let about: AboutData = { quran: undefined, reciter: undefined };
/** Surahs asked for so far: the file, null when not installed, 'failed' when the fetch failed; absent while loading. */
const surahs = new Map<number, SurahFile | null | 'failed'>();
/** True once the Qur'an index fetch has failed (so the reader offers a retry instead of waiting). */
let quranFailed = false;
/** Per-ayah recitation; it outlives the reader view so a language switch does not stop it. */
let recitation: Recitation | null = null;
/** The one <audio> and its mini-bar; they sit outside #app, so route changes never rebuild them. */
const player = new AudioPlayer();
player.mount(document.body);

const TABS: { href: string; key: StringKey; views: Route['view'][] }[] = [
  { href: '#/', key: 'tabHome', views: ['home', 'agenda', 'audio', 'gallery', 'video', 'about'] },
  { href: '#/quran', key: 'tabQuran', views: ['quran', 'surah'] },
  { href: '#/classes', key: 'tabClasses', views: ['classes'] },
];

function header(s: Snapshot | null): string {
  const logo = s?.mosque.logo ? `<img class="logo" src="${esc(apiUrl(`/media/${encodeURIComponent(s.mosque.logo)}`))}" alt="">` : STAR_LOGO;
  const name = s ? esc(s.mosque.name) : 'Masjid';
  return `<header class="top">${logo}<h1 class="clamp">${name}</h1><button type="button" class="lang" data-act="lang" lang="${lang === 'id' ? 'en' : 'id'}" aria-label="${esc(t('language', lang))}">${t('languageShort', lang)}</button></header>`;
}

function tabs(): string {
  const items = TABS.map(
    (tab) => `<a href="${tab.href}"${tab.views.includes(current.view) ? ' aria-current="page"' : ''}>${esc(t(tab.key, lang))}</a>`,
  );
  return `<nav class="tabs" aria-label="${esc(t('tabs', lang))}">${items.join('')}</nav>`;
}

function body(s: Snapshot, now: Date): HTMLElement {
  switch (current.view) {
    case 'home':
      return renderHome(s, now, lang, clockState(), visitSeed);
    case 'classes':
      return renderClasses(s, now, lang, clockState());
    case 'agenda':
      return renderAgenda(s, now, lang, clockState());
    case 'audio':
      return renderAudio(s, now, lang, player);
    case 'gallery':
      return renderGallery(s, now, lang);
    case 'video':
      return renderVideo(s, now, lang);
    case 'about':
      return renderAbout(s, now, lang, about);
    default:
      return quranBody();
  }
}

/** The reader: the surah list, or one surah. The data is fetched on arrival and the view is built once it is here. */
function quranBody(): HTMLElement {
  const q = about.quran;
  if (q === undefined) return quranFailed ? message('offline', true) : renderQuranList(undefined, lang, null);
  if (current.view === 'quran' || q === null) return renderQuranList(q, lang, getLastRead());
  const n = current.n!;
  const file = surahs.get(n);
  if (file === undefined) return renderQuranList(undefined, lang, null);
  if (file === 'failed') return message('offline', true);
  if (file === null) return renderQuranList(null, lang, null);
  if (about.reciter && !recitation) {
    recitation = new Recitation(player, about.reciter, {
      ayahsIn: (s) => q.surahs[s - 1]?.ayahs ?? 0,
      label: (s, a) => `${q.surahs[s - 1]?.tr ?? s}: ${a === 0 ? t('bismillah', lang) : `${t('ayah', lang)} ${a}`}`,
    });
  }
  return renderSurah(file, q, { lang, translation: getTranslation(), fontSize: getFontSize(), reciter: about.reciter ?? null, ...(current.a !== undefined ? { a: current.a } : {}), recitation });
}

function message(key: StringKey, retry: boolean): HTMLElement {
  const card = document.createElement('section');
  card.className = 'card';
  card.innerHTML = `<p>${t(key, lang)}</p>${retry ? `<button type="button" class="btn" data-act="retry">${t('retry', lang)}</button>` : ''}`;
  return card;
}

/** A playing video must not be torn down by the background refresh, so that view is rebuilt only when its content changes. */
let lastKey: string | null = null;

/** The view on the page, so its subscriptions can be released when it is replaced. */
let shown: DisposableView | null = null;

function render(): void {
  const now = hubNow();
  const s = snapshot;
  player.setLang(lang);
  document.documentElement.lang = lang;
  const theme = (s?.theme ?? defaultTheme) as Theme;
  const period = s ? skyPeriodAt(computeDay(s, localDateOf(now, s.mosque.timezone)), now) : 'isya';
  applyTheme(document.documentElement, theme, period);
  themeColor?.setAttribute('content', theme.sky[period].gradient[0]);

  // The reader is not rebuilt by the background refresh (it would lose the scroll place and the search text); it is
  // rebuilt only when what it shows changes.
  const key = !s
    ? null
    : current.view === 'video'
      ? `${lang}|${stale}|${clockState()}|${JSON.stringify(s.content.photos)}`
      : current.view === 'quran' || current.view === 'surah'
        ? `${lang}|${stale}|${s.mosque.name}|${location.hash}|${about.quran === undefined ? (quranFailed ? 'x' : '?') : about.quran === null ? '-' : 'q'}|${about.reciter ?? '-'}|${typeof surahs.get(current.n ?? 0)}`
        : null;
  if (key !== null && key === lastKey) return;
  lastKey = key;

  const banner = s && stale ? `<p class="stale">${t('staleBanner', lang)}: <span class="num">${snapshotTime() ? hhmm(snapshotTime()!, s.mosque.timezone) : '--:--'}</span></p>` : '';
  shown?.dispose?.();
  shown = s ? body(s, now) : message(loaded ? 'offline' : 'loading', loaded);
  document.title = s?.mosque.name ?? 'Masjid';
  // A rebuild would drop keyboard focus; put it back on the same control.
  const focused = document.activeElement;
  const act = focused?.closest<HTMLElement>('[data-act]')?.dataset.act;
  const href = focused instanceof HTMLAnchorElement ? focused.getAttribute('href') : null;
  const file = focused instanceof HTMLElement ? focused.dataset.file : undefined;
  root.innerHTML = `${header(s)}${banner}<main></main>${tabs()}`;
  root.querySelector('main')!.append(shown);
  if (focused && focused !== document.body) {
    const again = act
      ? root.querySelector<HTMLElement>(`[data-act="${act}"]`)
      : href
        ? root.querySelector<HTMLElement>(`a[href="${href}"]`)
        : file !== undefined
          ? [...root.querySelectorAll<HTMLElement>('[data-file]')].find((e) => e.dataset.file === file)
          : null;
    again?.focus();
  }
}

let loaded = false;
async function refresh(): Promise<void> {
  const r = await loadSnapshot();
  loaded = true;
  if (r) ({ snapshot, stale } = r);
  render();
}

/**
 * The About credits and the reader both need the Qur'an index and the reciter's name; they are fetched the
 * first time one of those views is opened. The reader then fetches the surah it was asked for.
 */
async function loadQuran(): Promise<void> {
  const view = current.view;
  if (view !== 'about' && view !== 'quran' && view !== 'surah') return;
  if (about.quran === undefined || about.reciter === undefined) {
    const [quran, reciter] = await Promise.all([loadQuranIndex(), loadReciter()]);
    // A failed fetch leaves that part undefined (shown as loading), so the next visit asks again.
    about = { quran, reciter };
    quranFailed = quran === undefined;
    render();
  }
  const n = current.n;
  if (current.view === 'surah' && n !== undefined && about.quran && surahs.get(n) === undefined) {
    const file = await loadSurah(n);
    surahs.set(n, file === undefined ? 'failed' : file);
    render();
  }
}

/**
 * The hub's clock is asked at load and then every 5 minutes (and when the page comes back to the front).
 * Until the hub has answered once, the page says it is connecting and asks again every 15 s.
 */
let syncTimer: ReturnType<typeof setTimeout> | undefined;
async function sync(): Promise<void> {
  clearTimeout(syncTimer);
  await syncTime();
  render();
  syncTimer = setTimeout(() => void sync(), clockState() === 'pending' ? 15_000 : 5 * 60_000);
}

root.addEventListener('click', (e) => {
  const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
  if (act === 'lang') {
    lang = lang === 'id' ? 'en' : 'id';
    setLang(lang);
    render();
  } else if (act === 'retry') {
    for (const [n, f] of surahs) if (f === 'failed') surahs.delete(n);
    quranFailed = false;
    void refresh();
    void loadQuran();
  }
});

addEventListener('hashchange', () => {
  current = route(location.hash);
  render();
  scrollTo(0, 0);
  void loadQuran();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void sync();
    void refresh();
  }
});

// Paint this visit's earlier snapshot at once (marked stale), then ask the hub again.
const cached = cachedSnapshot();
if (cached) ({ snapshot, stale } = cached);
render();
void sync();
void refresh();
void loadQuran();
setInterval(() => void refresh(), 60_000);
// The countdown is in whole minutes; refreshing the hero alone keeps it right without rebuilding the page.
setInterval(() => {
  const hero = root.querySelector('.view > .hero');
  if (!hero || !snapshot) return;
  const now = hubNow();
  hero.outerHTML = heroSection(snapshot, now, lang, clockState());
}, 15_000);
