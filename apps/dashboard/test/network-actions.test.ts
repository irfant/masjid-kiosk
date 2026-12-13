import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const USER = '00000000-0000-4000-8000-0000000000a2';
const SECRET = 'rahasia-wifi-1';

type Row = Record<string, unknown>;
const db = { network: null as Row | null, upserts: [] as Row[], writable: true };
let role: 'owner' | 'editor' | 'admin' = 'owner';
const publishAfterSave = vi.fn();

function client() {
  return {
    from(table: string) {
      expect(table).toBe('mosque_network');
      let upserted: Row | null = null;
      const q = {
        select: () => q,
        eq: () => q,
        upsert: (row: Row) => {
          upserted = row;
          return q;
        },
        maybeSingle: async () => ({ data: db.network ? { network: db.network } : null, error: null }),
        then(resolve: (v: unknown) => void) {
          if (upserted) {
            db.upserts.push(upserted);
            if (db.writable) db.network = upserted.network as Row;
          }
          resolve({ data: db.writable ? [{ mosque_id: A }] : [], error: null });
        },
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }));
vi.mock('@/lib/access', () => ({
  requireMember: vi.fn(async () => ({ user: { id: USER }, role })),
  canManage: (r: string) => r === 'owner' || r === 'admin',
}));
vi.mock('@/lib/publish', () => ({ publishAfterSave: (...a: unknown[]) => publishAfterSave(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { saveNetwork } = await import('@/lib/settings-actions');

beforeEach(() => {
  db.network = null;
  db.upserts = [];
  db.writable = true;
  role = 'owner';
  publishAfterSave.mockReset();
});

describe('saveNetwork', () => {
  it('rejects SSID over 32 bytes and passwords outside 8–63', async () => {
    const cases: { input: unknown; path: string }[] = [
      { input: { ssid: 'a'.repeat(33) }, path: 'network.ssid' },
      // 11 emoji = 44 bytes though only 11 characters
      { input: { ssid: '🕌'.repeat(11) }, path: 'network.ssid' },
      { input: { ssid: 'Masjid\u0007' }, path: 'network.ssid' },
      { input: { ssid: 'Masjid\u0085Kita' }, path: 'network.ssid' }, // a C1 control (NEL)
      { input: { ssid: 'Masjid\u009fKita' }, path: 'network.ssid' },
      { input: { ssid: 'Masjid', password: 'short' }, path: 'network.password' },
      { input: { ssid: 'Masjid', password: 'x'.repeat(64) }, path: 'network.password' },
      { input: { ssid: 'Masjid', password: 'kata sandi é1' }, path: 'network.password' },
      { input: { ssid: 7 }, path: 'network.ssid' },
      { input: { ssid: 'Masjid', password: ' leading-space1' }, path: 'network.password' },
      { input: { ssid: 'Masjid', password: 'trailing-space1 ' }, path: 'network.password' },
    ];
    for (const c of cases) {
      const r = await saveNetwork(A, c.input);
      expect(r.ok, JSON.stringify(c.input)).toBe(false);
      if (!r.ok) expect(r.issues.map((i) => i.path)).toContain(c.path);
    }
    expect(db.upserts).toEqual([]);
    // the edges are fine: 32 bytes, 8 and 63 characters, and no password at all
    expect((await saveNetwork(A, { ssid: 'a'.repeat(32), password: 'x'.repeat(8) })).ok).toBe(true);
    expect((await saveNetwork(A, { ssid: '🕌'.repeat(8), password: 'y'.repeat(63) })).ok).toBe(true);
    expect((await saveNetwork(A, { ssid: 'Masjid Kita', password: '' })).ok).toBe(true);
    expect(db.upserts).toHaveLength(3);
  });

  it('allows quotes, backslashes and inner spaces in a password (hostapd reads to the end of the line)', async () => {
    const pw = 'ka"ta\\ban 12';
    const r = await saveNetwork(A, { ssid: 'Masjid Kita', password: pw });
    expect(r.ok).toBe(true);
    expect(db.upserts.at(-1)).toEqual({ mosque_id: A, network: { ssid: 'Masjid Kita', password: pw } });
  });

  it('editor cannot save network', async () => {
    role = 'editor';
    const r = await saveNetwork(A, { ssid: 'Masjid Kita', password: SECRET });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]!.message.id).toContain('pengurus utama');
    expect(db.upserts).toEqual([]);
  });

  it('password is not returned', async () => {
    const r = await saveNetwork(A, { ssid: 'Masjid Kita', password: SECRET });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(db.upserts).toEqual([{ mosque_id: A, network: { ssid: 'Masjid Kita', password: SECRET } }]);
    // a failure does not echo it either
    db.writable = false;
    const bad = await saveNetwork(A, { ssid: 'Masjid Kita', password: SECRET });
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).not.toContain(SECRET);
    const invalid = await saveNetwork(A, { ssid: 'x'.repeat(40), password: SECRET });
    expect(JSON.stringify(invalid)).not.toContain(SECRET);
  });

  it('keeps the saved password when none is sent, clears it with an empty one, and an empty name means the default', async () => {
    db.network = { ssid: 'Lama', password: SECRET };
    expect((await saveNetwork(A, { ssid: 'Baru' })).ok).toBe(true);
    expect(db.network).toEqual({ ssid: 'Baru', password: SECRET });
    expect((await saveNetwork(A, { ssid: '', password: '' })).ok).toBe(true);
    expect(db.network).toEqual({});
  });

  it('does not publish (the hub gets it from the device API, the snapshot never carries it)', async () => {
    await saveNetwork(A, { ssid: 'Masjid Kita', password: SECRET });
    expect(publishAfterSave).not.toHaveBeenCalled();
  });

  it('a write the database did not accept is not saved', async () => {
    db.writable = false;
    expect((await saveNetwork(A, { ssid: 'Masjid Kita' })).ok).toBe(false);
  });
});
