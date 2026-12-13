// In-memory token buckets (ruling P2-R4). Per process: a deployment with several instances needs
// a shared limiter instead (Plan 4); see apps/dashboard/README.md.

export type RateLimiterOptions = {
  /** Requests allowed per window; also the burst size. */
  limit: number;
  windowMs: number;
  now?: () => number;
  /** Most keys tracked; the least recently used are dropped beyond this. */
  maxKeys?: number;
};

export type Take = { ok: boolean; retryAfterS: number };

export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(o: RateLimiterOptions) {
    this.max = o.limit;
    this.windowMs = o.windowMs;
    this.now = o.now ?? Date.now;
    this.maxKeys = o.maxKeys ?? 10_000;
  }

  /** Whether `key` has a token now, without spending it (and without tracking a new key). */
  peek(key: string): Take {
    const b = this.buckets.get(key);
    if (!b) return { ok: true, retryAfterS: 0 };
    const tokens = Math.min(this.max, b.tokens + ((this.now() - b.at) * this.max) / this.windowMs);
    if (tokens >= 1) return { ok: true, retryAfterS: 0 };
    const msPerToken = this.windowMs / this.max;
    return { ok: false, retryAfterS: Math.max(1, Math.ceil(((1 - tokens) * msPerToken) / 1000)) };
  }

  /** Spends one token for `key`. Refills continuously at `limit` per `windowMs`. */
  take(key: string): Take {
    const now = this.now();
    let b = this.buckets.get(key);
    if (b) {
      b.tokens = Math.min(this.max, b.tokens + ((now - b.at) * this.max) / this.windowMs);
      b.at = now;
      this.buckets.delete(key); // re-inserted below: Map order is least recently used first
    } else {
      b = { tokens: this.max, at: now };
    }
    this.buckets.set(key, b);
    while (this.buckets.size > this.maxKeys) this.buckets.delete(this.buckets.keys().next().value as string);

    if (b.tokens >= 1) {
      b.tokens -= 1;
      return { ok: true, retryAfterS: 0 };
    }
    const msPerToken = this.windowMs / this.max;
    return { ok: false, retryAfterS: Math.max(1, Math.ceil(((1 - b.tokens) * msPerToken) / 1000)) };
  }

  get limit(): number {
    return this.max;
  }

  get size(): number {
    return this.buckets.size;
  }
}

/**
 * Proxies in front of this server that append to X-Forwarded-For (env TRUSTED_PROXY_HOPS,
 * default 1, at least 1). See apps/dashboard/README.md, "Client address".
 */
export function trustedProxyHops(): number {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? '1');
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * The client's address for rate limiting (ruling P2-R5): the entry `hops` from the RIGHT of
 * X-Forwarded-For, i.e. the one written by the outermost proxy we trust. Entries to its left
 * were sent by the client and are ignored, so a forged header cannot pick its own bucket.
 * With fewer entries than hops, the leftmost entry is used. Next's own server fills the header
 * with the socket address when no proxy sent one (route handlers cannot read the socket), so
 * null means neither is available; callers then use one shared bucket.
 */
export function clientIp(req: Request, hops = trustedProxyHops()): string | null {
  const parts = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts[Math.max(0, parts.length - hops)]!;
}
