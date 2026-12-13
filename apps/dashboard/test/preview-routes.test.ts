import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSnapshot, mediaKey, MemoryCloudDb, MemoryObjectStore, publishMosque, type DeviceApiDeps } from '@masjid/cloud';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { photo, sampleContent } from '../../../packages/cloud/test/fixtures';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const USER = '00000000-0000-4000-8000-0000000000a2';
const NOW = new Date('2026-11-23T03:00:00Z');

// ------------------------------------------------------------------ the user's RLS client
const state = {
  user: { id: USER } as { id: string } | null,
  memberOf: [A] as string[],
  admin: false,
  /** media rows the user can see through RLS */
  media: [] as { mosque_id: string | null; sha256: string; ext: string }[],
};

function client() {
  return {
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    rpc: async () => ({ data: state.admin, error: null }),
    from(table: string) {
      const where: [string, unknown][] = [];
      let orMosque: string | null = null;
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => (where.push([c, v]), q),
        or: (expr: string) => ((orMosque = /mosque_id\.eq\.([^,]+)/.exec(expr)?.[1] ?? null), q),
        order: () => q,
        limit: () => q,
        maybeSingle: async () => {
          if (table === 'mosque_members') {
            const m = where.find(([c]) => c === 'mosque_id')?.[1] as string;
            return { data: state.memberOf.includes(m) ? { role: 'editor' } : null, error: null };
          }
          return { data: null, error: null };
        },
        then: (res: (v: unknown) => void) => {
          if (table !== 'media') return res({ data: [], error: null });
          const rows = state.media.filter(
            (r) => where.every(([c, v]) => (r as Record<string, unknown>)[c] === v) && (orMosque === null || r.mosque_id === null || r.mosque_id === orMosque),
          );
          return res({ data: rows, error: null });
        },
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error(`NEXT_REDIRECT ${url}`), { digest: `NEXT_REDIRECT;replace;${url};307;` });
  }),
  forbidden: vi.fn(() => {
    throw Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  }),
}));

let deps: DeviceApiDeps & { db: MemoryCloudDb; store: MemoryObjectStore };
vi.mock('@/lib/cloud', () => ({ getCloudDeps: () => deps }));

// A stand-in for apps/screen/dist.
const dist = mkdtempSync(join(tmpdir(), 'screen-dist-'));
mkdirSync(join(dist, 'assets'));
writeFileSync(
  join(dist, 'index.html'),
  '<!doctype html><html><head><meta name="masjid-api-base" content=""><link rel="stylesheet" href="assets/app.css"></head><body><div id="root"></div><script src="assets/app.js"></script></body></html>',
);
writeFileSync(join(dist, 'assets', 'app.js'), 'console.log("tv")');
writeFileSync(join(dist, 'assets', 'app.css'), 'body{}');
writeFileSync(join(dist, 'secret.txt'), 'not an asset');
process.env.MASJID_SCREEN_DIST = dist;
process.env.S3_ENDPOINT = 'http://127.0.0.1:54321/storage/v1/s3';
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const tv = await import('@/app/preview/[mosqueId]/tv/route');
const assets = await import('@/app/preview/[mosqueId]/assets/[file]/route');
const snapshot = await import('@/app/preview/[mosqueId]/api/snapshot/route');
const version = await import('@/app/preview/[mosqueId]/api/version/route');
const time = await import('@/app/preview/[mosqueId]/api/time/route');
const media = await import('@/app/preview/[mosqueId]/media/[file]/route');

const req = (path: string) => new Request(`http://localhost:3000${path}`);
const ctx = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });

beforeEach(() => {
  state.user = { id: USER };
  state.memberOf = [A];
  state.admin = false;
  state.media = [];
  deps = {
    db: new MemoryCloudDb(),
    store: new MemoryObjectStore(),
    now: () => NOW,
    buckets: { public: 'masjid-public', private: 'masjid-private' },
  };
  deps.db.addMosque(sampleContent(A), 'pk-a');
  deps.db.addMosque(sampleContent(B, { mosque: { ...sampleContent(B).mosque, name: 'Masjid Nurul Huda' } }), 'pk-b');
});

describe('TV preview routes', () => {
  it('preview snapshot equals buildSnapshot of current rows', async () => {
    // version 0: never published
    let res = await snapshot.GET(req(`/preview/${A}/api/snapshot`), ctx({ mosqueId: A }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual(JSON.parse(JSON.stringify(buildSnapshot((await deps.db.loadMosqueContent(A))!, 0, NOW))));

    // published once, then a change saved but not yet published: the preview shows the change
    expect((await publishMosque(deps, A, USER)).ok).toBe(true);
    const c = deps.db.contents.get(A)!;
    c.sermons = [{ id: 's1', date: '2026-11-27', title_id: 'Menjaga amanah', title_en: '', khatib: 'Ust. A', imam: 'Ust. B' }];
    res = await snapshot.GET(req(`/preview/${A}/api/snapshot`), ctx({ mosqueId: A }));
    const body = await res.json();
    expect(body).toEqual(JSON.parse(JSON.stringify(buildSnapshot((await deps.db.loadMosqueContent(A))!, 1, NOW))));
    expect(body.version).toBe(1);
    expect(body.content.sermon.title.id).toBe('Menjaga amanah');
  });

  it('preview refuses non-member', async () => {
    const calls: [string, () => Promise<Response>][] = [
      ['tv', () => tv.GET(req(`/preview/${B}/tv?screen=main`), ctx({ mosqueId: B }))],
      ['assets', () => assets.GET(req(`/preview/${B}/assets/app.js`), ctx({ mosqueId: B, file: 'app.js' }))],
      ['snapshot', () => snapshot.GET(req(`/preview/${B}/api/snapshot`), ctx({ mosqueId: B }))],
      ['version', () => version.GET(req(`/preview/${B}/api/version`), ctx({ mosqueId: B }))],
      ['time', () => time.GET(req(`/preview/${B}/api/time`), ctx({ mosqueId: B }))],
      ['media', () => media.GET(req(`/preview/${B}/media/x.jpg`), ctx({ mosqueId: B, file: `${'a'.repeat(64)}.jpg` }))],
    ];
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
    }
    // signed out: to the login page
    state.user = null;
    await expect(snapshot.GET(req(`/preview/${A}/api/snapshot`), ctx({ mosqueId: A }))).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT') });
    // a platform admin may preview any mosque
    state.user = { id: USER };
    state.admin = true;
    expect((await snapshot.GET(req(`/preview/${B}/api/snapshot`), ctx({ mosqueId: B }))).status).toBe(200);
  });

  it('serves the screen bundle with the API base injected, never cached', async () => {
    const res = await tv.GET(req(`/preview/${A}/tv?screen=main`), ctx({ mosqueId: A }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).toContain(`<meta name="masjid-api-base" content="/preview/${A}">`);
    expect(html).not.toContain('content=""');
    const csp = res.headers.get('content-security-policy')!;
    for (const d of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "frame-ancestors 'self'", "object-src 'none'"]) expect(csp).toContain(d);
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).toMatch(/img-src 'self' data: http:\/\/127\.0\.0\.1:54321/);

    const js = await assets.GET(req(`/preview/${A}/assets/app.js`), ctx({ mosqueId: A, file: 'app.js' }));
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toMatch(/javascript/);
    expect(js.headers.get('cache-control')).toBe('no-store');
    expect(await js.text()).toBe('console.log("tv")');
    const css = await assets.GET(req(`/preview/${A}/assets/app.css`), ctx({ mosqueId: A, file: 'app.css' }));
    expect(css.headers.get('content-type')).toMatch(/^text\/css/);
  });

  it('serves only files inside dist/assets', async () => {
    for (const file of ['../secret.txt', '..%2Fsecret.txt', 'secret.txt', '../index.html', '.', '', 'missing.js']) {
      const res = await assets.GET(req(`/preview/${A}/assets/x`), ctx({ mosqueId: A, file }));
      expect(res.status, file).toBe(404);
    }
  });

  it('version is the published version; time is server now with a trusted clock', async () => {
    expect(await (await version.GET(req(`/preview/${A}/api/version`), ctx({ mosqueId: A }))).json()).toEqual({ version: 0 });
    await publishMosque(deps, A, USER);
    const v = await version.GET(req(`/preview/${A}/api/version`), ctx({ mosqueId: A }));
    expect(v.headers.get('cache-control')).toBe('no-store');
    expect(await v.json()).toEqual({ version: 1 });

    const before = Date.now();
    const t = await (await time.GET(req(`/preview/${A}/api/time`), ctx({ mosqueId: A }))).json();
    expect(t.clock).toEqual({ state: 'trusted', reason: 'ntp' });
    expect(Date.parse(t.now)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(t.now)).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('media redirects to a signed URL of the owner prefix, and 404s otherwise', async () => {
    const own = photo(A, 'm1').row;
    const platform = photo(null, 'm2', 1).row;
    const foreign = photo(B, 'm3', 2).row;
    state.media = [own, platform, foreign];

    const r1 = await media.GET(req('/x'), ctx({ mosqueId: A, file: `${own.sha256}.jpg` }));
    expect(r1.status).toBe(302);
    expect(r1.headers.get('location')).toBe(`memory://masjid-private/${mediaKey(A, `${own.sha256}.jpg`)}?method=GET&expires=900`);
    expect(r1.headers.get('cache-control')).toBe('no-store');

    const r2 = await media.GET(req('/x'), ctx({ mosqueId: A, file: `${platform.sha256}.jpg` }));
    expect(r2.headers.get('location')).toContain(`media/platform/${platform.sha256}.jpg`);

    // another mosque's file (visible to an admin through RLS) is not served under this mosque
    expect((await media.GET(req('/x'), ctx({ mosqueId: A, file: `${foreign.sha256}.jpg` }))).status).toBe(404);
    for (const file of ['nope.jpg', `${own.sha256}.exe`, `../${own.sha256}.jpg`, `${own.sha256}`]) {
      expect((await media.GET(req('/x'), ctx({ mosqueId: A, file }))).status, file).toBe(404);
    }
  });

  it('answers 422 with plain-language issues when the content cannot be built', async () => {
    const c = deps.db.contents.get(A)!;
    c.mosque.timezone = 'Mars/Olympus';
    const res = await snapshot.GET(req(`/preview/${A}/api/snapshot`), ctx({ mosqueId: A }));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe('invalid_content');
    expect(body.issues[0].message.id).toEqual(expect.any(String));
  });
});
