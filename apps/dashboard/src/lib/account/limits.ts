import 'server-only';
import { RateLimiter } from '@/lib/rate-limit';

/**
 * "Lupa kata sandi?" requests per client address: 5 per 15 minutes; requests without an address
 * share one bucket with 10x the limit. (A 'use server' module may only export functions, hence
 * this separate module.)
 */
const RESET_WINDOW_MS = 15 * 60 * 1000;
export const resetLimits = {
  perIp: new RateLimiter({ limit: 5, windowMs: RESET_WINDOW_MS }),
  shared: new RateLimiter({ limit: 50, windowMs: RESET_WINDOW_MS }),
};

/**
 * Failed sign-ins per client address: 10 per 15 minutes; then the address must wait, and its
 * attempts are not even sent to Supabase Auth. Sign-in goes from this server to Supabase, so
 * Supabase's own per-IP limit (sign_in_sign_ups) sees the server's address: without this, one
 * stranger guessing passwords would use up that limit for every committee member. Successful
 * sign-ins are not counted. Requests without an address share a bucket with 10x the limit.
 */
const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
export const signInLimits = {
  perIp: new RateLimiter({ limit: 10, windowMs: SIGN_IN_WINDOW_MS }),
  shared: new RateLimiter({ limit: 100, windowMs: SIGN_IN_WINDOW_MS }),
};
