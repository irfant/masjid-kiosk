import { createHash, timingSafeEqual } from 'node:crypto';
import { republishAll } from '@/lib/republish';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store' } as const;
const unauthorized = () => Response.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });

/** Constant-time comparison of two strings of any length (sha256 of each, then timingSafeEqual). */
function same(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

let warnedUnset = false;

/**
 * Nightly republish (schedule it for 00:05 WIB, see README): publishes every mosque so content
 * whose time has passed (last week's sermon, ended announcements) leaves the screens even when
 * nobody edits anything. Requires header `x-cron-secret` equal to env CRON_SECRET; neither is
 * ever logged. Returns each mosque's result.
 */
export async function POST(req: Request): Promise<Response> {
  const expected = process.env.CRON_SECRET ?? '';
  if (expected.length < 32) {
    if (!warnedUnset) {
      warnedUnset = true;
      console.warn('cron republish: CRON_SECRET is not set (or shorter than 32 characters); every call is refused');
    }
    return unauthorized();
  }
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!same(got, expected)) return unauthorized();

  const results = await republishAll(null);
  return Response.json({ ok: results.every((r) => r.ok), results }, { headers: NO_STORE });
}
