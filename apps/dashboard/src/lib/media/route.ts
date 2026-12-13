import 'server-only';
import type { LocalText } from '@masjid/core';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { lm } from '@/i18n/local';
import { json, limited, readBody } from '@/lib/device-route';
import { RateLimiter } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Both media routes share one budget per signed-in user: 60 calls a minute. */
export const mediaLimiter = new RateLimiter({ limit: 60, windowMs: 60_000 });

export const fail = (status: number, error: string, message: LocalText) => json(status, { error, message });

export type MediaCtx = { sb: SupabaseClient; user: User; body: Record<string, unknown>; mosqueId: string };

/**
 * A POST JSON route for the signed-in committee (user session, not a device token): the user must
 * be signed in (401), within the rate limit (429), send `content-type: application/json` (415), a JSON object of at most 16 KB, and be a
 * member of `body.mosqueId` or a platform admin (403). Editors qualify: uploading is not owner-only.
 * Membership is read through the user's own RLS client, so the database has the last word.
 */
export function mediaRoute(name: string, handler: (ctx: MediaCtx) => Promise<Response>) {
  return async function POST(req: Request): Promise<Response> {
    try {
      const sb = await createClient();
      const { data } = await sb.auth.getUser();
      const user = data.user;
      if (!user) return fail(401, 'unauthorized', lm('media.api.signin'));

      const t = mediaLimiter.take(user.id);
      if (!t.ok) return limited(t.retryAfterS);

      if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) return fail(415, 'unsupported_media_type', lm('media.api.contentType'));

      const text = await readBody(req);
      if (text === 'too_large') return fail(413, 'too_large', lm('media.api.tooLarge'));
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return fail(400, 'invalid_request', lm('media.api.json'));
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return fail(400, 'invalid_request', lm('media.api.json'));
      }
      const mosqueId = (body as Record<string, unknown>).mosqueId;
      if (typeof mosqueId !== 'string' || !UUID.test(mosqueId)) {
        return fail(400, 'invalid_request', lm('media.api.mosque'));
      }

      const m = await sb.from('mosque_members').select('role').eq('mosque_id', mosqueId).eq('user_id', user.id).maybeSingle();
      if (m.error) throw new Error('membership lookup failed');
      if (!m.data) {
        const a = await sb.rpc('is_platform_admin');
        if (a.error || a.data !== true) return fail(403, 'forbidden', lm('media.api.forbidden'));
      }
      return await handler({ sb, user, body: body as Record<string, unknown>, mosqueId });
    } catch (e) {
      console.error(`media route ${name} failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      return fail(500, 'internal', lm('media.api.internal'));
    }
  };
}
