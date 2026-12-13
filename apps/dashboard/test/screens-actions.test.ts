import { deviceSync, MemoryCloudDb, MemoryObjectStore, pairStart, pairStatus, publishMosque, type DeviceApiDeps } from '@masjid/cloud';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleContent } from '../../../packages/cloud/test/fixtures';
import { clockStateOf, versionStatus } from '@/lib/screens/display';
import { screenKeyFromName } from '@/lib/screens/keys';
import { FakeSupabase } from './stubs/fake-supabase';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const USER = '00000000-0000-4000-8000-0000000000a2';
const S_MAIN = '11111111-0001-4000-8000-000000000001';
const S_B = '22222222-0001-4000-8000-000000000009';

let role: 'owner' | 'editor' | 'admin' = 'owner';
const fake = new FakeSupabase();
let deps: DeviceApiDeps & { db: MemoryCloudDb };
const publishAfterSave = vi.fn(async () => ({ ok: true as const, version: 7 }));

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fake.client() }));
vi.mock('@/lib/access', () => ({
  requireMember: vi.fn(async () => ({ user: { id: USER }, role })),
  canManage: (r: string) => r === 'owner' || r === 'admin',
}));
vi.mock('@/lib/cloud', () => ({ getCloudDeps: () => deps }));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...(a as [])) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const actions = await import('@/lib/screens/actions');

beforeEach(() => {
  role = 'owner';
  fake.ops = [];
  fake.guard = () => null;
  fake.tables = {
    screens: [
      { id: S_MAIN, mosque_id: A, key: 'main', name_id: 'Aula utama', name_en: 'Main hall' },
      { id: S_B, mosque_id: B, key: 'ruang-wanita', name_id: 'Ruang wanita', name_en: '' },
    ],
  };
  publishAfterSave.mockClear();
  deps = {
    db: new MemoryCloudDb(),
    store: new MemoryObjectStore(),
    now: () => new Date('2026-11-23T03:00:00Z'),
    buckets: { public: 'masjid-public', private: 'masjid-private' },
  };
  deps.db.addMosque(sampleContent(A), 'pk-a');
  deps.db.addMosque(sampleContent(B), 'pk-b');
});

async function newCode() {
  const r = await pairStart(deps, { softwareVersion: '0.2.0' });
  return r.body as { code: string; deviceId: string; pairingSecret: string };
}

describe('screen keys and display helpers', () => {
  it('derives a key from the name, unique within the mosque', () => {
    expect(screenKeyFromName('Ruang Wanita', [])).toBe('ruang-wanita');
    expect(screenKeyFromName('  Aula Utama (lantai 2)! ', [])).toBe('aula-utama-lantai-2');
    expect(screenKeyFromName('Ruang Wanita', ['ruang-wanita'])).toBe('ruang-wanita-2');
    expect(screenKeyFromName('Ruang Wanita', ['ruang-wanita', 'ruang-wanita-2'])).toBe('ruang-wanita-3');
    expect(screenKeyFromName('Mushalla Ibu-ibu é', [])).toBe('mushalla-ibu-ibu-e');
    expect(screenKeyFromName('!!!', [])).toBe('layar');
    expect(screenKeyFromName('مصلى', ['layar'])).toBe('layar-2');
    const long = screenKeyFromName('x'.repeat(80), ['x'.repeat(40)]);
    expect(long).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
    expect(long).not.toBe('x'.repeat(40));
  });

  it('reads the clock state of the last heartbeat', () => {
    expect(clockStateOf({ softwareVersion: '1', clock: { state: 'trusted', reason: 'ntp' } })).toBe('trusted');
    expect(clockStateOf({ softwareVersion: '1', clock: { state: 'unverified', reason: 'ntp-stale' } })).toBe('unverified');
    expect(clockStateOf({ softwareVersion: '1', clock: { state: 'untrusted', reason: 'rtc-invalid' } })).toBe('untrusted');
    expect(clockStateOf({ softwareVersion: '1' })).toBe('unknown');
    expect(clockStateOf(null)).toBe('unknown');
    expect(clockStateOf({ clock: { state: 'weird' } })).toBe('unknown');
  });

  it('compares the device version with the published one', () => {
    expect(versionStatus(5, 5)).toBe('current');
    expect(versionStatus(3, 5)).toBe('behind');
    expect(versionStatus(null, 5)).toBe('none');
  });
});

describe('Layar actions', () => {
  it('an owner adds a screen: key from the name, written through RLS, then published', async () => {
    const r = await actions.addScreen({ mosqueId: A, nameId: 'Ruang Wanita', nameEn: "Women's hall" });
    expect(r).toEqual({ ok: true, version: 7 });
    expect(fake.tables.screens!.find((s) => s.mosque_id === A && s.key === 'ruang-wanita')).toMatchObject({ name_id: 'Ruang Wanita', name_en: "Women's hall" });
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
  });

  it('refuses an empty or too long name', async () => {
    expect((await actions.addScreen({ mosqueId: A, nameId: '  ', nameEn: '' })).ok).toBe(false);
    expect((await actions.addScreen({ mosqueId: A, nameId: 'x'.repeat(61), nameEn: '' })).ok).toBe(false);
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('renames a screen of this mosque only (the key stays)', async () => {
    expect((await actions.renameScreen({ mosqueId: A, screenId: S_MAIN, nameId: 'Ruang utama', nameEn: '' })).ok).toBe(true);
    expect(fake.tables.screens![0]).toMatchObject({ key: 'main', name_id: 'Ruang utama' });
    const other = await actions.renameScreen({ mosqueId: A, screenId: S_B, nameId: 'Diambil alih', nameEn: '' });
    expect(other.ok).toBe(false);
    expect(fake.tables.screens![1]!.name_id).toBe('Ruang wanita');
  });

  it('editors cannot add, rename, claim or revoke (checked on the server)', async () => {
    role = 'editor';
    const { code } = await newCode();
    expect((await actions.addScreen({ mosqueId: A, nameId: 'Ruang Wanita', nameEn: '' })).ok).toBe(false);
    expect((await actions.renameScreen({ mosqueId: A, screenId: S_MAIN, nameId: 'X', nameEn: '' })).ok).toBe(false);
    const claim = await actions.claimDevice({ mosqueId: A, code, screenKey: 'main' });
    expect(claim).toMatchObject({ ok: false, issues: [{ message: { id: expect.stringContaining('pengurus utama') } }] });
    expect(fake.ops.filter((o) => o.kind !== 'select')).toEqual([]);
    expect([...deps.db.devices.values()].every((d) => d.mosque_id === null)).toBe(true);
    expect((await actions.revokeDevice({ mosqueId: A, deviceId: '00000000-0000-4000-8000-000000000001' })).ok).toBe(false);
  });

  it('an owner claims a code for a screen; the hub then gets its token', async () => {
    const p = await newCode();
    const r = await actions.claimDevice({ mosqueId: A, code: p.code.toLowerCase(), screenKey: 'main' });
    expect(r.ok).toBe(true);
    const d = deps.db.devices.get(p.deviceId)!;
    expect(d.mosque_id).toBe(A);
    expect(d.screen_id).toBe(`${A}-s1`);
    const st = (await pairStatus(deps, { deviceId: p.deviceId, pairingSecret: p.pairingSecret })).body as { token?: string };
    expect(st.token).toEqual(expect.any(String));
  });

  it('publishes first when the mosque never published, so a new hub has content', async () => {
    const p = await newCode();
    await actions.claimDevice({ mosqueId: A, code: p.code, screenKey: 'main' });
    expect(publishAfterSave).toHaveBeenCalledWith(A, USER);
    publishAfterSave.mockClear();
    await publishMosque(deps, B, USER);
    const q = await newCode();
    await actions.claimDevice({ mosqueId: B, code: q.code, screenKey: 'main' });
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('explains wrong, expired, used and rate-limited codes in plain language', async () => {
    const msg = async (code: string, screenKey = 'main') => {
      const r = await actions.claimDevice({ mosqueId: A, code, screenKey });
      return r.ok ? 'ok' : r.issues[0]!.message.id;
    };
    expect(await msg('12')).toMatch(/6 huruf/);
    expect(await msg('ZZZZZZ')).toMatch(/tidak ditemukan/);
    const used = await newCode();
    expect(await msg(used.code)).toBe('ok');
    expect(await msg(used.code)).toMatch(/sudah dipakai/);
    const late = await newCode();
    deps.now = () => new Date('2026-11-23T03:20:00Z');
    expect(await msg(late.code)).toMatch(/kedaluwarsa/);
    expect(await msg((await newCode()).code, 'no-such-screen')).toMatch(/Layar/);
    for (let i = 0; i < 12; i++) await msg('YYYYYY');
    expect(await msg('YYYYYY')).toMatch(/15 menit/);
  });

  it('an owner revokes a device: its token stops working at once', async () => {
    const p = await newCode();
    await actions.claimDevice({ mosqueId: A, code: p.code, screenKey: 'main' });
    const { token } = (await pairStatus(deps, { deviceId: p.deviceId, pairingSecret: p.pairingSecret })).body as { token: string };
    await publishMosque(deps, A, USER);
    expect((await deviceSync(deps, { token })).status).toBe(200);

    // another mosque's owner cannot revoke it
    expect((await actions.revokeDevice({ mosqueId: B, deviceId: p.deviceId })).ok).toBe(false);
    expect((await deviceSync(deps, { token })).status).toBe(200);

    expect((await actions.revokeDevice({ mosqueId: A, deviceId: p.deviceId })).ok).toBe(true);
    expect((await deviceSync(deps, { token })).status).toBe(401);
  });
});
