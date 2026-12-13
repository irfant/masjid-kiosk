import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryCloudDb, MemoryObjectStore, mediaKey, type DeviceApiDeps } from '@masjid/cloud';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleContent } from '../../../packages/cloud/test/fixtures';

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

// A stand-in for apps/phone/dist.
const dist = mkdtempSync(join(tmpdir(), 'phone-dist-'));
mkdirSync(join(dist, 'assets'));
mkdirSync(join(dist, 'quran', 'surah'), { recursive: true });
writeFileSync(
  join(dist, 'index.html'),
  '<!doctype html><html><head><meta name="masjid-api-base" content=""><link rel="stylesheet" href="assets/app.abc.css"></head><body><div id="app"></div><script src="assets/app.abc.js"></script></body></html>',
);
writeFileSync(join(dist, 'assets', 'app.abc.js'), 'console.log("phone")');
writeFileSync(join(dist, 'assets', 'app.abc.css'), 'body{}');
// content hashes are base64url: they may start with '-' or '_'
writeFileSync(join(dist, 'assets', 'app.-mrKK5Pv.css'), 'p{}');
writeFileSync(join(dist, 'assets', 'font.35f4f02b.woff2'), 'font');
writeFileSync(join(dist, 'assets', 'app.abc.js.br'), 'not served');
writeFileSync(join(dist, 'quran', 'index.json'), '{"surahs":[]}');
writeFileSync(join(dist, 'quran', 'surah', '001.json'), '{"n":1}');
writeFileSync(join(dist, 'secret.txt'), 'not an asset');
process.env.MASJID_PHONE_DIST = dist;
process.env.S3_ENDPOINT = 'http://127.0.0.1:54321/storage/v1/s3';
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const phone = await import('@/app/preview/[mosqueId]/m/route');
const phoneAssets = await import('@/app/preview/[mosqueId]/m/assets/[file]/route');
const phoneQuran = await import('@/app/preview/[mosqueId]/m/quran/[...path]/route');
const quranAudio = await import('@/app/preview/[mosqueId]/api/quran-audio/route');
const media = await import('@/app/preview/[mosqueId]/media/[file]/route');

const req = (path: string) => new Request(`http://localhost:3000${path}`);
const ctx = <P extends Record<string, string | string[]>>(p: P) => ({ params: Promise.resolve(p) });

beforeEach(() => {
  state.user = { id: USER };
  state.memberOf = [A];
  state.admin = false;
  state.media = [];
  deps = { db: new MemoryCloudDb(), store: new MemoryObjectStore(), now: () => NOW, buckets: { public: 'masjid-public', private: 'masjid-private' } };
  deps.db.addMosque(sampleContent(A), 'pk-a');
  deps.db.addMosque(sampleContent(B), 'pk-b');
});

describe('phone preview routes', () => {
  it('non-member is refused (403), signed-out goes to login, an admin may look', async () => {
    const calls: [string, () => Promise<Response>][] = [
      ['page', () => phone.GET(req(`/preview/${B}/m/`), ctx({ mosqueId: B }))],
      ['assets', () => phoneAssets.GET(req('/x'), ctx({ mosqueId: B, file: 'app.abc.js' }))],
      ['quran', () => phoneQuran.GET(req('/x'), ctx({ mosqueId: B, path: ['index.json'] }))],
      ['quran-audio', () => quranAudio.GET(req('/x'), ctx({ mosqueId: B }))],
    ];
    for (const [name, call] of calls) await expect(call(), name).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
    state.user = null;
    await expect(phone.GET(req(`/preview/${A}/m/`), ctx({ mosqueId: A }))).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT') });
    state.user = { id: USER };
    state.admin = true;
    expect((await phone.GET(req(`/preview/${B}/m/`), ctx({ mosqueId: B }))).status).toBe(200);
  });

  it('api base meta points to the preview', async () => {
    const res = await phone.GET(req(`/preview/${A}/m/`), ctx({ mosqueId: A }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).toContain(`<meta name="masjid-api-base" content="/preview/${A}">`);
    expect(html).not.toContain('content=""');
    expect(html).toContain('assets/app.abc.js'); // relative: resolves under /preview/<id>/m/
  });

  it('/m redirects to /m/ so the relative asset paths resolve', async () => {
    const res = await phone.GET(req(`/preview/${A}/m?x=1`), ctx({ mosqueId: A }));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(`/preview/${A}/m/?x=1`);
  });

  it('CSP header present', async () => {
    const res = await phone.GET(req(`/preview/${A}/m/`), ctx({ mosqueId: A }));
    const csp = res.headers.get('content-security-policy')!;
    for (const d of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "frame-ancestors 'self'", "object-src 'none'"]) expect(csp).toContain(d);
    expect(csp).toMatch(/media-src 'self' http:\/\/127\.0\.0\.1:54321/);
    expect(csp).not.toContain('unsafe-inline');
  });

  it('answers 503 when the phone page is not built', async () => {
    const keep = process.env.MASJID_PHONE_DIST;
    process.env.MASJID_PHONE_DIST = join(dist, 'nope');
    try {
      expect((await phone.GET(req(`/preview/${A}/m/`), ctx({ mosqueId: A }))).status).toBe(503);
    } finally {
      process.env.MASJID_PHONE_DIST = keep;
    }
  });

  it('serves assets and Quran data from the build, and nothing else', async () => {
    const js = await phoneAssets.GET(req('/x'), ctx({ mosqueId: A, file: 'app.abc.js' }));
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toMatch(/javascript/);
    expect(await js.text()).toBe('console.log("phone")');
    const hashed = await phoneAssets.GET(req('/x'), ctx({ mosqueId: A, file: 'app.-mrKK5Pv.css' }));
    expect(hashed.status).toBe(200);
    expect(hashed.headers.get('content-type')).toMatch(/^text\/css/);
    expect((await phoneAssets.GET(req('/x'), ctx({ mosqueId: A, file: 'font.35f4f02b.woff2' }))).headers.get('content-type')).toBe('font/woff2');
    for (const file of ['../secret.txt', 'secret.txt', '..%2Fsecret.txt', 'app.abc.js.br', 'missing.js', '.']) {
      expect((await phoneAssets.GET(req('/x'), ctx({ mosqueId: A, file }))).status, file).toBe(404);
    }
    const idx = await phoneQuran.GET(req('/x'), ctx({ mosqueId: A, path: ['index.json'] }));
    expect(idx.status).toBe(200);
    expect(idx.headers.get('content-type')).toMatch(/json/);
    expect(await idx.json()).toEqual({ surahs: [] });
    expect((await phoneQuran.GET(req('/x'), ctx({ mosqueId: A, path: ['surah', '001.json'] }))).status).toBe(200);
    for (const path of [['..', 'secret.txt'], ['surah', '..', '..', 'secret.txt'], ['surah', '999.json'], ['surah'], ['index.json.br'], ['surah', '%2e%2e']]) {
      expect((await phoneQuran.GET(req('/x'), ctx({ mosqueId: A, path }))).status, path.join('/')).toBe(404);
    }
  });

  it('the preview holds no recitation audio', async () => {
    const res = await quranAudio.GET(req('/x'), ctx({ mosqueId: A }));
    expect(await res.json()).toEqual({ reciter: null });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('recordings (mp3, m4a) get a signed URL like photos', async () => {
    const sha = 'a'.repeat(64);
    state.media = [{ mosque_id: A, sha256: sha, ext: 'mp3' }, { mosque_id: A, sha256: 'b'.repeat(64), ext: 'm4a' }];
    const r = await media.GET(req('/x'), ctx({ mosqueId: A, file: `${sha}.mp3` }));
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toContain(mediaKey(A, `${sha}.mp3`));
    expect((await media.GET(req('/x'), ctx({ mosqueId: A, file: `${'b'.repeat(64)}.m4a` }))).status).toBe(302);
  });
});
