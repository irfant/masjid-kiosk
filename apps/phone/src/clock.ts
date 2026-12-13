import type { ClockAssessment } from '@masjid/core';
import { apiUrl } from '@masjid/web';

/** What the page knows about the hub's clock. `pending` is before the first answer. */
export type ClockState = 'pending' | ClockAssessment['state'];

const TIMEOUT_MS = 5_000;
const STATES = new Set(['trusted', 'unverified', 'untrusted']);

let offset = 0;
let state: ClockState = 'pending';

/** Forgets everything (tests; a page reload does the same). */
export function resetClock(): void {
  offset = 0;
  state = 'pending';
}

/** Whether prayer times and dates may be shown: the hub vouches for its clock, or flags it unverified. */
export const hasTimes = (s: ClockState): boolean => s === 'trusted' || s === 'unverified';

export const clockState = (): ClockState => state;

/** The hub's time: the phone's own clock is never used for prayer times, only ticked forward from this. */
export const hubNow = (): Date => new Date(Date.now() + offset);

/**
 * Asks the hub what time it is and whether it believes its own clock. A hub that cannot be asked
 * (or answers nonsense) leaves the state as it was: `pending` before the first answer (the page says it
 * is connecting and the caller retries), otherwise the earlier answer keeps ticking, since the offset
 * between the two clocks does not change. Only the hub itself can make the clock `untrusted`.
 */
export async function syncTime(): Promise<void> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const sent = Date.now();
    const res = await fetch(apiUrl('/api/time'), { cache: 'no-store', signal: ac.signal });
    if (!res.ok) throw new Error(`time: ${res.status}`);
    const body = (await res.json()) as { now?: unknown; clock?: { state?: unknown } };
    const hub = typeof body.now === 'string' ? Date.parse(body.now) : NaN;
    const next = body.clock?.state;
    if (!Number.isFinite(hub) || typeof next !== 'string' || !STATES.has(next)) throw new Error('time: bad reply');
    // The hub stamped its reply about halfway through the round trip.
    offset = hub - (sent + Date.now()) / 2;
    state = next as ClockState;
  } catch {
    // keep what is known
  } finally {
    clearTimeout(timer);
  }
}
