/** Screen keys as the dashboard makes them (apps/dashboard/src/lib/screens/keys.ts). */
const SCREEN_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Which screen this TV shows. A `?screen=` in the page URL wins (the dashboard's preview, a
 * player pinned by hand). Otherwise the screen the hub was paired for, as its GET /api/pairing
 * reports it (`{ state: 'paired', screen }`). Otherwise `main`: a hub without cloud features has
 * no /api/pairing, and one paired without a screen reports none (Plan 1 behaviour).
 */
export function resolveScreenKey(urlParam: string | null, paired: string | null): string {
  if (urlParam) return urlParam;
  if (paired && SCREEN_KEY.test(paired)) return paired;
  return 'main';
}

/** The paired screen from an /api/pairing answer, or null. */
export function pairedScreenOf(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { state?: unknown; screen?: unknown };
  return b.state === 'paired' && typeof b.screen === 'string' && SCREEN_KEY.test(b.screen) ? b.screen : null;
}
