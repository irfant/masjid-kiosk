import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSupabase } from './stubs/fake-supabase';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const OWNER = '00000000-0000-4000-8000-0000000000a2';
const EDITOR = '00000000-0000-4000-8000-0000000000a3';
const OTHER = '00000000-0000-4000-8000-0000000000a4';
const NEW_ID = '00000000-0000-4000-8000-0000000000b1';

let role: 'owner' | 'editor' | 'admin' = 'owner';
const fake = new FakeSupabase();
type U = { id: string; email: string; email_confirmed_at: string | null; last_sign_in_at: string | null };
const ACTIVE = { email_confirmed_at: '2026-11-01T00:00:00Z', last_sign_in_at: '2026-11-20T00:00:00Z' };
const users: U[] = [
  { id: OWNER, email: 'pengurus@masjid.test', ...ACTIVE },
  { id: EDITOR, email: 'editor@masjid.test', ...ACTIVE },
  { id: OTHER, email: 'lain@masjid.test', ...ACTIVE },
];
/** Like Supabase Auth: inviting a confirmed account is refused (email_exists); an unconfirmed one gets the invite again. */
const admin = {
  inviteUserByEmail: vi.fn(async (email: string, _o?: { redirectTo?: string }) => {
    const u = users.find((x) => x.email === email);
    if (u?.email_confirmed_at) {
      return { data: { user: null }, error: { status: 422, code: 'email_exists', message: 'A user with this email address has already been registered' } };
    }
    if (u) return { data: { user: { id: u.id, email } }, error: null };
    users.push({ id: NEW_ID, email, email_confirmed_at: null, last_sign_in_at: null });
    return { data: { user: { id: NEW_ID, email } }, error: null };
  }),
  listUsers: vi.fn(async ({ page = 1 }: { page?: number; perPage?: number } = {}) => ({
    data: { users: page === 1 ? users : [] },
    error: null,
  })),
  getUserById: vi.fn(async (id: string) => ({ data: { user: users.find((u) => u.id === id) ?? null }, error: null })),
};

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client() }));
const resetPasswordForEmail = vi.fn(async (_email: string, _o?: { redirectTo?: string }) => ({ data: {}, error: null }));
vi.mock('@/lib/supabase/service', () => ({ serviceClient: () => ({ auth: { admin, resetPasswordForEmail } }) }));
vi.mock('@/lib/access', () => ({
  requireMember: vi.fn(async () => ({ user: { id: OWNER }, role })),
  canManage: (r: string) => r === 'owner' || r === 'admin',
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'localhost:3000', 'x-forwarded-proto': 'http' }) }));

const m = await import('@/lib/members/actions');

/** The last-owner trigger (P2-R3), as Postgres reports it. */
const LAST_OWNER = { code: '23514', message: 'a mosque must keep at least one owner' };

beforeEach(() => {
  role = 'owner';
  users.splice(3);
  Object.values(admin).forEach((f) => f.mockClear());
  resetPasswordForEmail.mockClear();
  fake.ops = [];
  fake.tables = {
    mosque_members: [
      { mosque_id: A, user_id: OWNER, role: 'owner' },
      { mosque_id: A, user_id: EDITOR, role: 'editor' },
      { mosque_id: B, user_id: OTHER, role: 'owner' },
    ],
  };
  fake.guard = (op, rows) => {
    if (op.table !== 'mosque_members' || (op.kind !== 'update' && op.kind !== 'delete')) return null;
    for (const r of rows) {
      if (r.role !== 'owner') continue;
      if (op.kind === 'update' && (op.payload as { role?: string }).role === 'owner') continue;
      const others = fake.tables.mosque_members!.filter((x) => x.mosque_id === r.mosque_id && x.role === 'owner' && x.user_id !== r.user_id);
      if (others.length === 0) return LAST_OWNER;
    }
    return null;
  };
});

describe('Anggota actions', () => {
  it('invites a new email with the chosen role: service invite with redirect to /auth/callback, membership through RLS', async () => {
    const r = await m.inviteMember({ mosqueId: A, email: ' Baru@Masjid.test ', role: 'editor' });
    expect(r).toMatchObject({ ok: true, message: { id: expect.stringContaining('baru@masjid.test') } });
    expect(admin.inviteUserByEmail).toHaveBeenCalledWith('baru@masjid.test', { redirectTo: 'http://localhost:3000/auth/callback' });
    expect(fake.tables.mosque_members).toContainEqual(expect.objectContaining({ mosque_id: A, user_id: NEW_ID, role: 'editor' }));
  });

  it('adds an existing account directly, without an invitation', async () => {
    const r = await m.inviteMember({ mosqueId: A, email: 'lain@masjid.test', role: 'owner' });
    expect(r.ok).toBe(true);
    expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(fake.tables.mosque_members).toContainEqual(expect.objectContaining({ mosque_id: A, user_id: OTHER, role: 'owner' }));
  });

  it('an account that was never confirmed or used (e.g. made through a sign-up form) is invited, not added silently', async () => {
    const SIGNUP = '00000000-0000-4000-8000-0000000000c1';
    users.push({ id: SIGNUP, email: 'calon@masjid.test', email_confirmed_at: null, last_sign_in_at: null });
    const r = await m.inviteMember({ mosqueId: A, email: 'calon@masjid.test', role: 'owner' });
    expect(r.ok).toBe(true);
    // The owner of the address must follow the link sent to it.
    expect(admin.inviteUserByEmail).toHaveBeenCalledWith('calon@masjid.test', { redirectTo: 'http://localhost:3000/auth/callback' });
    expect(fake.tables.mosque_members).toContainEqual(expect.objectContaining({ mosque_id: A, user_id: SIGNUP, role: 'owner' }));
  });

  it('re-inviting a member who never signed in sends a new invitation and says so', async () => {
    const PENDING = '00000000-0000-4000-8000-0000000000c2';
    users.push({ id: PENDING, email: 'tertunda@masjid.test', email_confirmed_at: null, last_sign_in_at: null });
    fake.tables.mosque_members!.push({ mosque_id: A, user_id: PENDING, role: 'editor' });
    const r = await m.inviteMember({ mosqueId: A, email: 'tertunda@masjid.test', role: 'editor' });
    expect(r).toMatchObject({ ok: true, message: { id: expect.stringContaining('Tautan baru dikirim'), en: expect.stringContaining('new link was sent') } });
    expect(admin.inviteUserByEmail).toHaveBeenCalledWith('tertunda@masjid.test', { redirectTo: 'http://localhost:3000/auth/callback' });
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
    expect(fake.ops.filter((o) => o.kind === 'insert')).toEqual([]);
  });

  it('a member whose account is confirmed but never signed in gets a password link (invitations are refused for confirmed accounts)', async () => {
    const CONFIRMED = '00000000-0000-4000-8000-0000000000c3';
    users.push({ id: CONFIRMED, email: 'belum-masuk@masjid.test', email_confirmed_at: '2026-11-01T00:00:00Z', last_sign_in_at: null });
    fake.tables.mosque_members!.push({ mosque_id: A, user_id: CONFIRMED, role: 'editor' });
    const r = await m.inviteMember({ mosqueId: A, email: 'belum-masuk@masjid.test', role: 'editor' });
    expect(r).toMatchObject({ ok: true, message: { id: expect.stringContaining('Tautan baru dikirim') } });
    expect(resetPasswordForEmail).toHaveBeenCalledWith('belum-masuk@masjid.test', { redirectTo: 'http://localhost:3000/auth/callback?next=/akun/sandi' });
  });

  it('says so when the email is already a member, before sending anything', async () => {
    const r = await m.inviteMember({ mosqueId: A, email: 'editor@masjid.test', role: 'editor' });
    expect(r).toMatchObject({ ok: false, issues: [{ message: { id: expect.stringContaining('sudah menjadi anggota') } }] });
    expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(fake.ops.filter((o) => o.kind === 'insert')).toEqual([]);
    // a racing insert (23505) reads the same
    fake.guard = (op) => (op.kind === 'insert' ? { code: '23505', message: 'duplicate key' } : null);
    const raced = await m.inviteMember({ mosqueId: A, email: 'lain@masjid.test', role: 'editor' });
    expect(raced).toMatchObject({ ok: false, issues: [{ message: { id: expect.stringContaining('sudah menjadi anggota') } }] });
  });

  it('answers new and existing addresses with the same message', async () => {
    const fresh = await m.inviteMember({ mosqueId: A, email: 'baru@masjid.test', role: 'editor' });
    const known = await m.inviteMember({ mosqueId: A, email: 'lain@masjid.test', role: 'editor' });
    const text = (r: typeof fresh, email: string) => (r.ok ? r.message.id.replace(email, '<email>') : 'failed');
    expect(text(fresh, 'baru@masjid.test')).toBe(text(known, 'lain@masjid.test'));
    expect(admin.inviteUserByEmail).toHaveBeenCalledOnce();
  });

  it('in production, links in emails need SITE_URL (never the Host header)', async () => {
    const env = process.env as Record<string, string | undefined>;
    const before = { NODE_ENV: env.NODE_ENV, SITE_URL: env.SITE_URL };
    try {
      env.NODE_ENV = 'production';
      delete env.SITE_URL;
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect((await m.inviteMember({ mosqueId: A, email: 'baru@masjid.test', role: 'editor' })).ok).toBe(false);
      expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
      env.SITE_URL = 'https://dasbor.example.org/';
      expect((await m.inviteMember({ mosqueId: A, email: 'baru@masjid.test', role: 'editor' })).ok).toBe(true);
      expect(admin.inviteUserByEmail).toHaveBeenCalledWith('baru@masjid.test', { redirectTo: 'https://dasbor.example.org/auth/callback' });
    } finally {
      env.NODE_ENV = before.NODE_ENV;
      if (before.SITE_URL === undefined) delete env.SITE_URL;
      else env.SITE_URL = before.SITE_URL;
      vi.restoreAllMocks();
    }
  });

  it('refuses a malformed email or role without calling the auth server', async () => {
    for (const input of [
      { mosqueId: A, email: 'bukan-email', role: 'editor' },
      { mosqueId: A, email: 'a@b.test', role: 'admin' },
      { mosqueId: 'x', email: 'a@b.test', role: 'editor' },
    ]) {
      expect((await m.inviteMember(input)).ok).toBe(false);
    }
    expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it('editors cannot invite, change roles or remove (checked on the server)', async () => {
    role = 'editor';
    expect((await m.inviteMember({ mosqueId: A, email: 'baru@masjid.test', role: 'editor' })).ok).toBe(false);
    expect((await m.changeMemberRole({ mosqueId: A, userId: OWNER, role: 'editor' })).ok).toBe(false);
    expect((await m.removeMember({ mosqueId: A, userId: OWNER })).ok).toBe(false);
    expect(admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(fake.ops.filter((o) => o.kind !== 'select')).toEqual([]);
  });

  it('changes a role and removes a member of this mosque', async () => {
    expect((await m.changeMemberRole({ mosqueId: A, userId: EDITOR, role: 'owner' })).ok).toBe(true);
    expect(fake.tables.mosque_members!.find((r) => r.user_id === EDITOR)!.role).toBe('owner');
    expect((await m.removeMember({ mosqueId: A, userId: EDITOR })).ok).toBe(true);
    expect(fake.tables.mosque_members!.some((r) => r.mosque_id === A && r.user_id === EDITOR)).toBe(false);
    // the row is scoped by mosque: another mosque's member is untouched
    expect((await m.removeMember({ mosqueId: A, userId: OTHER })).ok).toBe(false);
    expect(fake.tables.mosque_members!.some((r) => r.user_id === OTHER)).toBe(true);
  });

  it('the last owner cannot be removed or demoted: the database refusal reads in plain language', async () => {
    const LAST = 'Masjid harus punya minimal satu pengurus utama.';
    const demote = await m.changeMemberRole({ mosqueId: A, userId: OWNER, role: 'editor' });
    expect(demote).toMatchObject({ ok: false, issues: [{ message: { id: LAST } }] });
    const remove = await m.removeMember({ mosqueId: A, userId: OWNER });
    expect(remove).toMatchObject({ ok: false, issues: [{ message: { id: LAST } }] });
    expect(fake.tables.mosque_members!.find((r) => r.user_id === OWNER)!.role).toBe('owner');
  });
});
