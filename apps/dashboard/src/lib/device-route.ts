import 'server-only';
import { hashToken, type ApiResult, type DeviceApiDeps } from '@masjid/cloud';
import { getCloudDeps } from '@/lib/cloud';
import { clientIp, RateLimiter } from '@/lib/rate-limit';

/** Largest accepted request body (16 KB). */
export const MAX_BODY_BYTES = 16 * 1024;
const MINUTE = 60_000;

/** When no client address is known, everyone shares one bucket with this many times the limit. */
export const SHARED_BUCKET_FACTOR = 10;

/** A per-IP limit plus the shared fallback bucket for requests without an address. */
export type IpLimit = { perIp: RateLimiter; shared: RateLimiter };
const ipLimit = (limit: number): IpLimit => ({
  perIp: new RateLimiter({ limit, windowMs: MINUTE }),
  shared: new RateLimiter({ limit: limit * SHARED_BUCKET_FACTOR, windowMs: MINUTE }),
});

/** Ruling P2-R4: per-IP limits for pairing, per-token limits for the authenticated calls. */
export const deviceLimits = {
  pairStart: ipLimit(5),
  pairStatus: ipLimit(60),
  /** sync + ack + heartbeat together, keyed by sha256(token). */
  token: new RateLimiter({ limit: 30, windowMs: MINUTE }),
  /** sync + ack + heartbeat per IP, so made-up tokens cannot flood the database lookups. */
  tokenIp: ipLimit(120),
};

let warnedNoAddress = false;
function takeIp(limit: IpLimit, req: Request, name: string) {
  const ip = clientIp(req);
  if (ip) return limit.perIp.take(ip);
  if (!warnedNoAddress) {
    warnedNoAddress = true;
    console.warn(`device route ${name}: request without X-Forwarded-For; rate limiting with one shared bucket (see README, "Client address")`);
  }
  return limit.shared.take(`shared:${name}`);
}

type Handler = (deps: DeviceApiDeps, input: unknown) => Promise<ApiResult>;
type Options = {
  /** Per-IP limit. */
  ip: IpLimit;
  /** Set for routes authenticated by `Authorization: Bearer <device token>`. */
  token?: RateLimiter;
};

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export const limited = (retryAfterS: number) => json(429, { error: 'rate_limited' }, { 'retry-after': String(retryAfterS) });

function bearer(req: Request): string | undefined {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '');
  return m?.[1];
}

/** The body as text, or 'too_large' past MAX_BODY_BYTES (checked while streaming, not only by header). */
export async function readBody(req: Request): Promise<string | 'too_large'> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return 'too_large';
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return 'too_large';
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * A POST JSON route around a packages/cloud device handler: rate limits, a 16 KB body limit, the
 * device token from `Authorization: Bearer` (a `token` in the body is ignored), and the handler's
 * { status, body } returned as is. Errors never echo request data.
 */
export function deviceRoute(name: string, handler: Handler, opts: Options) {
  return async function POST(req: Request): Promise<Response> {
    const ip = takeIp(opts.ip, req, name);
    if (!ip.ok) return limited(ip.retryAfterS);
    const token = opts.token ? bearer(req) : undefined;
    if (opts.token && token) {
      const t = opts.token.take(hashToken(token));
      if (!t.ok) return limited(t.retryAfterS);
    }

    const text = await readBody(req);
    if (text === 'too_large') return json(413, { error: 'too_large' });
    let body: unknown;
    try {
      body = text.trim() === '' ? undefined : JSON.parse(text);
    } catch {
      return json(400, { error: 'invalid_request' });
    }

    let input: unknown = body;
    if (opts.token) {
      if (body !== undefined && (typeof body !== 'object' || body === null || Array.isArray(body))) {
        return json(400, { error: 'invalid_request' });
      }
      input = { ...(body as object | undefined), token };
    }

    try {
      const r = await handler(getCloudDeps(), input);
      return json(r.status, r.body);
    } catch (e) {
      console.error(`device route ${name} failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      return json(500, { error: 'internal' });
    }
  };
}
