import { beforeEach, describe, expect, it, vi } from 'vitest';

// M2: failed sign-ins are limited per client address before they reach Supabase Auth, whose
// own per-IP limit only ever sees this server's address.

let xff = '203.0.113.7';
const signInWithPassword = vi.fn(async ({ password }: { email: string; password: string }) =>
  password === 'benar-sekali' ? { error: null } : { error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } },
);
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { signInWithPassword } }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': xff }) }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/lib/access', () => ({ safeNext: (n: string) => n || '/' }));

const { signIn } = await import('@/app/login/actions');
const { signInLimits } = await import('@/lib/account/limits');

const form = (email: string, password: string) => {
  const f = new FormData();
  f.set('email', email);
  f.set('password', password);
  return f;
};

beforeEach(() => {
  signInWithPassword.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('signIn per-address limit', () => {
  it('after 10 failed sign-ins from one address, the 11th is refused without calling Supabase, with the same answer for any account', async () => {
    xff = '203.0.113.7';
    for (let i = 0; i < 10; i++) expect(await signIn({}, form('pengurus@masjid.test', `salah-${i}`))).toMatchObject({ error: 'invalid' });
    expect(signInWithPassword).toHaveBeenCalledTimes(10);
    // even the right password, and an unknown address, get the same neutral answer
    expect(await signIn({}, form('pengurus@masjid.test', 'benar-sekali'))).toEqual({ error: 'limited', email: 'pengurus@masjid.test' });
    expect(await signIn({}, form('tidak-ada@masjid.test', 'apa-saja'))).toEqual({ error: 'limited', email: 'tidak-ada@masjid.test' });
    expect(signInWithPassword).toHaveBeenCalledTimes(10);

    // another address is not affected
    xff = '198.51.100.9';
    await expect(signIn({}, form('pengurus@masjid.test', 'benar-sekali'))).rejects.toThrow('NEXT_REDIRECT');
  });

  it('successful sign-ins are not counted', async () => {
    xff = '192.0.2.44';
    for (let i = 0; i < 15; i++) await expect(signIn({}, form('editor@masjid.test', 'benar-sekali'))).rejects.toThrow('NEXT_REDIRECT');
    expect(signInLimits.perIp.peek('192.0.2.44').ok).toBe(true);
  });
});
