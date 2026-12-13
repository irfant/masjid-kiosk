import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = '00000000-0000-4000-8000-0000000000a2';

/** Rows the signed-in user can see through RLS: their own memberships only. */
let visibleMemberships: { mosque_id: string; user_id: string; role: string }[] = [];
let currentUser: { id: string; email: string } | null = null;
let platformAdmin = false;

/** A tiny stand-in for the user's RLS client: filters `visibleMemberships` by the eq() calls. */
function mockClient() {
  return {
    auth: { getUser: async () => ({ data: { user: currentUser }, error: currentUser ? null : { message: 'no session' } }) },
    rpc: async (fn: string) => {
      expect(fn).toBe('is_platform_admin');
      return { data: platformAdmin, error: null };
    },
    from(table: string) {
      expect(table).toBe('mosque_members');
      const filters: [string, unknown][] = [];
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => {
          filters.push([col, v]);
          return q;
        },
        maybeSingle: async () => {
          const rows = visibleMemberships.filter((r) => filters.every(([c, v]) => (r as Record<string, unknown>)[c] === v));
          return { data: rows[0] ? { role: rows[0].role } : null, error: null };
        },
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => mockClient() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error('NEXT_FORBIDDEN 403');
  }),
}));

const { requireMember, safeNext } = await import('@/lib/access');
const nav = await import('next/navigation');

beforeEach(() => {
  vi.mocked(nav.forbidden).mockClear();
  vi.mocked(nav.redirect).mockClear();
  currentUser = { id: OWNER_A, email: 'pengurus@masjid.test' };
  visibleMemberships = [{ mosque_id: A, user_id: OWNER_A, role: 'owner' }];
  platformAdmin = false;
});

describe('requireMember', () => {
  it('returns the user and role for their own mosque', async () => {
    const r = await requireMember(A);
    expect(r.role).toBe('owner');
    expect(r.user.id).toBe(OWNER_A);
  });

  it('rejects other mosque', async () => {
    await expect(requireMember(B)).rejects.toThrow('NEXT_FORBIDDEN 403');
    expect(nav.forbidden).toHaveBeenCalledOnce();
  });

  it('rejects a malformed mosque id with 403', async () => {
    await expect(requireMember('not-a-uuid')).rejects.toThrow('NEXT_FORBIDDEN 403');
  });

  it('redirects to /login when signed out', async () => {
    currentUser = null;
    await expect(requireMember(A)).rejects.toThrow(`NEXT_REDIRECT /login?next=%2Fm%2F${A}`);
  });
});

describe('requireMember for platform admins', () => {
  it('gives a platform admin without a membership row role admin', async () => {
    currentUser = { id: '00000000-0000-4000-8000-0000000000a1', email: 'admin@masjid.test' };
    visibleMemberships = [];
    platformAdmin = true;
    const r = await requireMember(A);
    expect(r.role).toBe('admin');
    expect(nav.forbidden).not.toHaveBeenCalled();
  });

  it('still rejects a non-admin non-member', async () => {
    visibleMemberships = [];
    platformAdmin = false;
    await expect(requireMember(A)).rejects.toThrow('NEXT_FORBIDDEN 403');
  });
});

describe('safeNext (open redirect)', () => {
  it.each([
    ['/\t/evil.com'],
    ['/\n/evil.com'],
    ['/%09/evil.com'],
    ['/%0a/evil.com'],
    ['/\\evil.com'],
    ['/\\/evil.com'],
    ['/%5Cevil.com'],
    ['//evil.com'],
    ['/%2F/evil.com'],
    ['https://evil.com'],
    ['evil.com'],
    [''],
    [null],
  ])('refuses %j', (next) => {
    expect(safeNext(next)).toBe('/');
    expect(safeNext(next, '/home')).toBe('/home');
  });

  it('passes a same-site path with its query', () => {
    expect(safeNext(`/m/${A}/jadwal?x=1`)).toBe(`/m/${A}/jadwal?x=1`);
    expect(safeNext('/m/a#b')).toBe('/m/a#b');
  });
});
