import type { ClockAssessment, Lang, Snapshot } from '@masjid/core';
import { apiUrl } from '@masjid/web';
import { nextPhoto, renderScreen, rotate, tick, type ScreenInput } from './render';
import { pairedScreenOf, resolveScreenKey } from './screen-key';

const params = new URLSearchParams(location.search);
const urlScreen = params.get('screen');
/** The screen the hub was paired for (GET /api/pairing); kept through failed polls. */
let pairedScreen: string | null = null;
const langParam = params.get('lang');
const forcedLang: Lang | null = langParam === 'id' || langParam === 'en' ? langParam : null;
const root = document.getElementById('root')!;

let snapshot: Snapshot | null = null;
/** The hub's pending pairing code; only fetched while there is no snapshot. */
let pairing: { code: string; expiresAt: string } | null = null;
let version: number | null = null;
/** Hub clock minus page clock, from /api/time. */
let offset = 0;
/** Until /api/time answers, assume the worst: never show times from an unknown clock. */
let clock: ClockAssessment = { state: 'untrusted', reason: 'rtc-invalid' };

/** A hung request on a flaky link is abandoned so polls never pile up. */
const TIMEOUT_MS = 10_000;

async function getJson<T>(path: string): Promise<{ status: number; body: T | null }> {
  const res = await fetch(apiUrl(path), { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as T) };
}

// Network errors never blank the screen: each call keeps the last good value.
async function loadSnapshot(): Promise<void> {
  try {
    const r = await getJson<Snapshot>('/api/snapshot');
    snapshot = r.body;
    version = snapshot?.version ?? null;
  } catch {}
}

async function checkVersion(): Promise<void> {
  try {
    const r = await getJson<{ version: number | null }>('/api/version');
    if (r.body && r.body.version !== version) await loadSnapshot();
  } catch {}
}

/** 404 means cloud features are off on this hub: nothing is shown. */
async function loadPairing(): Promise<void> {
  lastPairingPoll = Date.now();
  try {
    const r = await getJson<{ state: string; code?: string; expiresAt?: string }>('/api/pairing');
    const b = r.body;
    pairing = b?.state === 'pending' && b.code && b.expiresAt ? { code: b.code, expiresAt: b.expiresAt } : null;
    if (b?.state === 'paired') pairedScreen = pairedScreenOf(b);
  } catch {
    pairing = null;
  }
}

let lastPairingPoll = 0;
/** Every 5 s while the screen is not showing content or a code is pending; every 60 s otherwise. */
function pairingTick(): void {
  if (!snapshot || pairing || Date.now() - lastPairingPoll >= 60_000) void loadPairing();
}

async function syncTime(): Promise<void> {
  try {
    const sent = Date.now();
    const r = await getJson<{ now: string; clock: ClockAssessment }>('/api/time');
    if (!r.body) return;
    // Assume the hub stamped the reply halfway through the round trip.
    offset = Date.parse(r.body.now) - (sent + Date.now()) / 2;
    clock = r.body.clock;
  } catch {}
}

function input(): ScreenInput {
  const lang = forcedLang ?? snapshot?.languages.primary ?? 'id';
  return { snapshot, screenId: resolveScreenKey(urlScreen, pairedScreen), lang, now: new Date(Date.now() + offset), clock, pairing };
}

function frame(): void {
  try {
    const i = input();
    if (document.documentElement.lang !== i.lang) document.documentElement.lang = i.lang;
    renderScreen(root, i);
    tick(root, i);
  } catch (e) {
    console.error(e);
  }
}

/** Scales the 1920 × 1080 layout to whatever the display reports. */
function fit(): void {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  root.style.transform = s === 1 ? '' : `scale(${s})`;
}

async function start(): Promise<void> {
  fit();
  addEventListener('resize', fit);
  await Promise.all([syncTime(), loadSnapshot()]);
  await loadPairing();
  frame();
  setInterval(frame, 1000);
  setInterval(() => void checkVersion(), 30_000);
  setInterval(() => void syncTime(), 60_000);
  setInterval(pairingTick, 5_000);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(() => rotate(root), 9_000);
    setInterval(() => nextPhoto(root), 7_000);
  }
}

void start();
