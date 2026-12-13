import { describe, expect, it } from 'vitest';
import { clientIp, RateLimiter, trustedProxyHops } from '@/lib/rate-limit';

describe('RateLimiter (token bucket)', () => {
  it('allows the limit per window, then refuses with a retry time, then refills', () => {
    let t = 0;
    const rl = new RateLimiter({ limit: 5, windowMs: 60_000, now: () => t });
    for (let i = 0; i < 5; i++) expect(rl.take('a').ok).toBe(true);
    const r = rl.take('a');
    expect(r.ok).toBe(false);
    expect(r.retryAfterS).toBeGreaterThan(0);
    expect(rl.take('b').ok).toBe(true); // keys are independent
    t += 12_000; // one token back (60 s / 5)
    expect(rl.take('a').ok).toBe(true);
    expect(rl.take('a').ok).toBe(false);
  });

  it('keeps memory bounded', () => {
    const rl = new RateLimiter({ limit: 1, windowMs: 60_000, now: () => 0, maxKeys: 100 });
    for (let i = 0; i < 1000; i++) rl.take(`k${i}`);
    expect(rl.size).toBeLessThanOrEqual(100);
  });
});

describe('clientIp (ruling P2-R5)', () => {
  const req = (xff?: string) => new Request('http://x', { headers: xff === undefined ? {} : { 'x-forwarded-for': xff } });

  it('uses the rightmost x-forwarded-for entry: a spoofed leftmost entry is ignored', () => {
    expect(clientIp(req('6.6.6.6, 203.0.113.7'), 1)).toBe('203.0.113.7');
    expect(clientIp(req(' 203.0.113.7 '), 1)).toBe('203.0.113.7');
  });

  it('with TRUSTED_PROXY_HOPS=2 takes the second entry from the right', () => {
    expect(clientIp(req('6.6.6.6, 203.0.113.7, 10.0.0.2'), 2)).toBe('203.0.113.7');
    // fewer entries than hops: the leftmost
    expect(clientIp(req('203.0.113.7'), 2)).toBe('203.0.113.7');
  });

  it('reads TRUSTED_PROXY_HOPS from the environment (default 1, invalid → 1)', () => {
    const prev = process.env.TRUSTED_PROXY_HOPS;
    try {
      delete process.env.TRUSTED_PROXY_HOPS;
      expect(trustedProxyHops()).toBe(1);
      process.env.TRUSTED_PROXY_HOPS = '2';
      expect(trustedProxyHops()).toBe(2);
      expect(clientIp(req('6.6.6.6, 203.0.113.7, 10.0.0.2'))).toBe('203.0.113.7');
      process.env.TRUSTED_PROXY_HOPS = '0';
      expect(trustedProxyHops()).toBe(1);
      process.env.TRUSTED_PROXY_HOPS = 'x';
      expect(trustedProxyHops()).toBe(1);
    } finally {
      if (prev === undefined) delete process.env.TRUSTED_PROXY_HOPS;
      else process.env.TRUSTED_PROXY_HOPS = prev;
    }
  });

  it('returns null without the header (x-real-ip is not trusted)', () => {
    expect(clientIp(req())).toBeNull();
    expect(clientIp(new Request('http://x', { headers: { 'x-real-ip': '198.51.100.2' } }))).toBeNull();
    expect(clientIp(req(' , '))).toBeNull();
  });
  it('peek reports a token without spending it or tracking a new key', () => {
    let t = 0;
    const rl = new RateLimiter({ limit: 2, windowMs: 1000, now: () => t });
    expect(rl.peek('a')).toEqual({ ok: true, retryAfterS: 0 });
    expect(rl.size).toBe(0);
    rl.take('a');
    rl.take('a');
    expect(rl.peek('a').ok).toBe(false);
    expect(rl.peek('a').ok).toBe(false);
    t = 500; // one token back
    expect(rl.peek('a').ok).toBe(true);
    expect(rl.take('a').ok).toBe(true);
    expect(rl.peek('a').ok).toBe(false);
  });
});
