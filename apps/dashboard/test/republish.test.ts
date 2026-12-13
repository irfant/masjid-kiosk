import { MemoryCloudDb, MemoryObjectStore, type DeviceApiDeps } from '@masjid/cloud';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleContent } from '../../../packages/cloud/test/fixtures';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SECRET = 'c0ffee'.repeat(10) + 'beef';

let deps: DeviceApiDeps & { db: MemoryCloudDb };
vi.mock('@/lib/cloud', () => ({ getCloudDeps: () => deps }));
const TWO = [
  { id: A, name: 'Masjid Al-Ikhlas' },
  { id: B, name: 'Masjid Nurul Huda' },
];
let mosques = TWO;
/** Like PostgREST: never more than max_rows (1000) rows per answer, whatever was asked. */
const MAX_ROWS = 1000;
vi.mock('@/lib/supabase/service', () => ({
  serviceClient: () => ({
    from: (table: string) => {
      expect(table).toBe('mosques');
      let range: [number, number] = [0, Infinity];
      const q = {
        select: () => q,
        order: () => q,
        range: (from: number, to: number) => ((range = [from, to]), q),
        then: (res: (v: unknown) => void) => res({ data: mosques.slice(range[0], Math.min(range[1] + 1, range[0] + MAX_ROWS)), error: null }),
      };
      return q;
    },
  }),
}));

const { POST } = await import('@/app/api/cron/republish/route');

const call = (secret?: string) =>
  POST(new Request('http://localhost:3000/api/cron/republish', { method: 'POST', headers: secret === undefined ? {} : { 'x-cron-secret': secret } }));

let logs: string[];
beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  deps = {
    db: new MemoryCloudDb(),
    store: new MemoryObjectStore(),
    now: () => new Date('2026-11-23T17:05:00Z'),
    buckets: { public: 'masjid-public', private: 'masjid-private' },
  };
  mosques = TWO;
  deps.db.addMosque(sampleContent(A), 'pk-a');
  deps.db.addMosque(sampleContent(B), 'pk-b');
  logs = [];
  for (const m of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
  }
});
afterEach(() => vi.restoreAllMocks());

const version = async (id: string) => (await deps.db.publishedState(id))!.version;

describe('POST /api/cron/republish', () => {
  it('republish requires secret and publishes all mosques', async () => {
    for (const bad of [undefined, '', 'nope', SECRET.slice(0, -1), `${SECRET}x`, SECRET.toUpperCase()]) {
      const res = await call(bad);
      expect(res.status, String(bad)).toBe(401);
      expect(await res.json()).toEqual({ error: 'unauthorized' });
    }
    expect(await version(A)).toBe(0);
    expect(await version(B)).toBe(0);

    // one at a time: never two publishes in flight
    let active = 0;
    let maxActive = 0;
    const load = deps.db.loadMosqueContent.bind(deps.db);
    const record = deps.db.recordPublish.bind(deps.db);
    deps.db.loadMosqueContent = async (id) => ((active++, (maxActive = Math.max(maxActive, active))), load(id));
    deps.db.recordPublish = async (...a) => {
      const r = await record(...a);
      active--;
      return r;
    };

    const res = await call(SECRET);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      results: [
        { mosqueId: A, name: 'Masjid Al-Ikhlas', ok: true, version: 1 },
        { mosqueId: B, name: 'Masjid Nurul Huda', ok: true, version: 1 },
      ],
    });
    expect(await version(A)).toBe(1);
    expect(await version(B)).toBe(1);
    expect(maxActive).toBe(1);
    // the publish is recorded without a user
    expect(deps.db.publishRows.get(A)!.published_by).toBeNull();
    // the secret is never logged
    expect(logs.join('\n')).not.toContain(SECRET);
  });

  it('reports failures per mosque and still publishes the others', async () => {
    deps.db.contents.get(A)!.mosque.timezone = 'Mars/Olympus';
    const res = await call(SECRET);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.results[0]).toMatchObject({ mosqueId: A, ok: false });
    expect(body.results[0].issues[0].message.id).toEqual(expect.any(String));
    expect(body.results[1]).toEqual({ mosqueId: B, name: 'Masjid Nurul Huda', ok: true, version: 1 });

    // a thrown error (e.g. database down) is one mosque's failure too
    deps.db.loadMosqueContent = async (id) => {
      if (id === B) throw new Error('connection refused');
      return null;
    };
    const again = await (await call(SECRET)).json();
    expect(again.results.map((r: { ok: boolean }) => r.ok)).toEqual([false, false]);
  });

  it('republishes every mosque even past the database\'s 1,000-row answers (pages of 500)', async () => {
    mosques = Array.from({ length: 1203 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `Masjid ${i}` }));
    const seen: string[] = [];
    deps.db.loadMosqueContent = async (id) => (seen.push(id), null);
    const body = await (await call(SECRET)).json();
    expect(body.results).toHaveLength(1203);
    expect(new Set(seen)).toEqual(new Set(mosques.map((m) => m.id)));
  });

  it('refuses every call while CRON_SECRET is unset', async () => {
    delete process.env.CRON_SECRET;
    expect((await call('')).status).toBe(401);
    expect((await call('undefined')).status).toBe(401);
    expect(await version(A)).toBe(0);
  });
});
