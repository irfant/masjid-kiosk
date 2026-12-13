import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPassword } from '@/lib/account/password';

const updateUser = vi.fn(async (_: { password: string }) => ({ error: null as null | { code: string } }));
const resetPasswordForEmail = vi.fn(async (_e: string, _o: { redirectTo: string }) => ({ error: null as null | { code?: string; status?: number } }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { updateUser, resetPasswordForEmail } }) }));
vi.mock('@/lib/access', () => ({ requireUser: vi.fn(async () => ({ id: 'u1', email: 'a@b.test' })) }));
let ip = '203.0.113.1';
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'localhost:3000', 'x-forwarded-for': ip }) }));

const { setPassword, requestPasswordReset } = await import('@/lib/account/actions');
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

let ipSeq = 1;
beforeEach(() => {
  ip = `203.0.113.${++ipSeq}`; // a fresh per-address bucket for each test
  updateUser.mockClear();
  resetPasswordForEmail.mockClear();
});

describe('password', () => {
  it('needs at least 8 characters, at most 72 bytes, typed twice the same', () => {
    expect(checkPassword('1234567', '1234567')).toBe('short');
    expect(checkPassword('x'.repeat(73), 'x'.repeat(73))).toBe('long');
    expect(checkPassword('ditulis-dua-kali', 'ditulis-dua-kal1')).toBe('mismatch');
    expect(checkPassword('ditulis-dua-kali', 'ditulis-dua-kali')).toBeNull();
  });

  it('setPassword checks on the server before calling Supabase Auth', async () => {
    expect(await setPassword({}, form({ password: 'pendek', confirm: 'pendek' }))).toEqual({ error: 'short' });
    expect(await setPassword({}, form({ password: 'cukup panjang', confirm: 'lain sekali' }))).toEqual({ error: 'mismatch' });
    expect(updateUser).not.toHaveBeenCalled();
    expect(await setPassword({}, form({ password: 'cukup panjang', confirm: 'cukup panjang' }))).toEqual({ ok: true });
    expect(updateUser).toHaveBeenCalledWith({ password: 'cukup panjang' });
    updateUser.mockResolvedValueOnce({ error: { code: 'same_password' } });
    expect(await setPassword({}, form({ password: 'cukup panjang', confirm: 'cukup panjang' }))).toEqual({ error: 'same' });
  });

  it('a reset request answers the same whatever happens to the address, through /auth/callback to /akun/sandi', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await requestPasswordReset({}, form({ email: ' Siapa@Masjid.test ' }))).toEqual({ sent: true });
    expect(resetPasswordForEmail).toHaveBeenCalledWith('siapa@masjid.test', { redirectTo: 'http://localhost:3000/auth/callback?next=/akun/sandi' });
    resetPasswordForEmail.mockResolvedValueOnce({ error: { code: 'unexpected_failure', status: 500 } });
    expect(await requestPasswordReset({}, form({ email: 'x@masjid.test' }))).toEqual({ sent: true });
    expect(await requestPasswordReset({}, form({ email: '' }))).toEqual({ error: 'missing' });
    warn.mockRestore();
  });

  it("Supabase's per-account cooldown (429, existing accounts only) does not reveal the account", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unknown = await requestPasswordReset({}, form({ email: 'tidak-ada@masjid.test' }));
    // an existing address submitted twice within 60 s: GoTrue refuses the second with 429
    const first = await requestPasswordReset({}, form({ email: 'ada@masjid.test' }));
    resetPasswordForEmail.mockResolvedValueOnce({ error: { code: 'over_email_send_rate_limit', status: 429 } });
    const second = await requestPasswordReset({}, form({ email: 'ada@masjid.test' }));
    expect(first).toEqual(unknown);
    expect(second).toEqual(unknown);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a thrown exception is logged without the address and answered the same', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    resetPasswordForEmail.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await requestPasswordReset({}, form({ email: 'rahasia@masjid.test' }))).toEqual({ sent: true });
    const logged = warn.mock.calls.flat().join(' ');
    expect(logged).toContain('TypeError');
    expect(logged).not.toContain('rahasia@masjid.test');
    expect(logged).not.toContain(ip);
    warn.mockRestore();
  });

  it('limits requests per client address (5 per 15 minutes) with the same neutral answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 5; i++) expect(await requestPasswordReset({}, form({ email: `a${i}@masjid.test` }))).toEqual({ sent: true });
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(5);
    expect(await requestPasswordReset({}, form({ email: 'a5@masjid.test' }))).toEqual({ sent: true });
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(5); // not passed on to Supabase
    // another address is not affected
    ip = '198.51.100.77';
    expect(await requestPasswordReset({}, form({ email: 'b@masjid.test' }))).toEqual({ sent: true });
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(6);
    warn.mockRestore();
  });
});
