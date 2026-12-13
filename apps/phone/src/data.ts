import { parseSnapshot, type Snapshot } from '@masjid/core';
import type { QuranIndex, SurahFile } from '@masjid/quran';
import { apiUrl } from '@masjid/web';

/** The visit's cache lives in sessionStorage, never localStorage: nothing outlasts the tab. */
const KEY = 'masjid.snapshot';
/** A hung request on a weak signal is abandoned so the cache can answer. */
const TIMEOUT_MS = 8_000;

type Cached = { snapshot: Snapshot; at: number };
let last: Cached | null = null;

/** Forgets the in-memory copy (tests; a page reload does the same). */
export function resetSnapshotCache(): void {
  last = null;
}

/** When the snapshot in use was fetched, or null. */
export const snapshotTime = (): Date | null => (last ? new Date(last.at) : null);

function readSession(): Cached | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as { snapshot: unknown; at: unknown };
    return typeof j.at === 'number' ? { snapshot: parseSnapshot(j.snapshot), at: j.at } : null;
  } catch {
    return null;
  }
}

function writeSession(c: Cached): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(c));
  } catch {}
}

/**
 * The mosque snapshot. A failed fetch (offline, captive sheet, bad reply) falls back to the last
 * good one with `stale: true`; null only when there has never been one this visit.
 */
export async function loadSnapshot(): Promise<{ snapshot: Snapshot; stale: boolean } | null> {
  // AbortSignal.timeout is missing before iOS 16 and Chrome 103, so the timer is set up by hand.
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(apiUrl('/api/snapshot'), { cache: 'no-cache', signal: ac.signal });
    if (!res.ok) throw new Error(`snapshot: ${res.status}`);
    last = { snapshot: parseSnapshot(await res.json()), at: Date.now() };
    writeSession(last);
    return { snapshot: last.snapshot, stale: false };
  } catch {
    last ??= readSession();
    return last ? { snapshot: last.snapshot, stale: true } : null;
  } finally {
    clearTimeout(timer);
  }
}

/** This visit's earlier snapshot, for painting at once while the network is asked again. */
export function cachedSnapshot(): { snapshot: Snapshot; stale: true } | null {
  last ??= readSession();
  return last ? { snapshot: last.snapshot, stale: true } : null;
}

let quranIndex: QuranIndex | null | undefined;

/**
 * The Qur'an index (`quran/index.json`, relative to the page so it works at /m/ and under a preview).
 * null when the data is not installed (404); undefined when it could not be asked (not remembered, so the next call tries again).
 */
export async function loadQuranIndex(): Promise<QuranIndex | null | undefined> {
  if (quranIndex !== undefined) return quranIndex;
  try {
    const res = await fetch('quran/index.json', { cache: 'no-cache' });
    if (res.status === 404) return (quranIndex = null);
    if (!res.ok) return undefined;
    return (quranIndex = (await res.json()) as QuranIndex);
  } catch {
    return undefined;
  }
}

/** Forgets the Qur'an index (tests). */
export function resetQuranIndex(): void {
  quranIndex = undefined;
}

const surahFiles = new Map<number, SurahFile | null>();

/**
 * One surah (`quran/surah/NNN.json`). null when it is not installed (404); undefined when it could not
 * be asked (not remembered, so the next call tries again).
 */
export async function loadSurah(n: number): Promise<SurahFile | null | undefined> {
  const known = surahFiles.get(n);
  if (known !== undefined) return known;
  try {
    const res = await fetch(`quran/surah/${String(n).padStart(3, '0')}.json`);
    if (res.status === 404) return surahFiles.set(n, null).get(n);
    if (!res.ok) return undefined;
    const file = (await res.json()) as SurahFile;
    surahFiles.set(n, file);
    return file;
  } catch {
    return undefined;
  }
}

/** Forgets the loaded surahs (tests). */
export function resetSurahs(): void {
  surahFiles.clear();
}

let reciterName: string | null | undefined;

/** The reciter whose recitation the hub holds, null when it holds none, undefined when it could not be asked. */
export async function loadReciter(): Promise<string | null | undefined> {
  if (reciterName !== undefined) return reciterName;
  try {
    const res = await fetch(apiUrl('/api/quran-audio'), { cache: 'no-cache' });
    if (!res.ok) return undefined;
    const j = (await res.json()) as { reciter?: unknown };
    return (reciterName = typeof j.reciter === 'string' ? j.reciter : null);
  } catch {
    return undefined;
  }
}
