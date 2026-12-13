import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { captiveHook } from './captive';
import { acceptsGzip } from './accept-encoding';

export const QURAN_AYAH_COUNT = 6236;
const YEAR_MS = 365 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const COUNT_TTL_MS = 30_000;

export type PhoneDeps = {
  /** The built apps/phone/dist. */
  dir: string;
  quranAudioDir: string;
  reciter: string;
  portalUrl: string;
  /** Host names that mean the hub itself; any other Host is redirected to the portal. */
  names: Set<string>;
};

/** `/m/` page, its assets and Quran text, recitation audio, the captive portal and `/`. */
export function registerPhoneRoutes(app: FastifyInstance, d: PhoneDeps): void {
  app.addHook('onRequest', captiveHook(d.names, d.portalUrl));

  // Static handlers see a path before it is normalised: refuse dot segments and encoded separators outright.
  app.addHook('onRequest', (req, reply, done) => {
    const path = req.url.split('?')[0] ?? '';
    if ((path.startsWith('/m/') || path.startsWith('/quran-audio/')) && /(^|[/\\])\.\.?([/\\]|$)|%2e|%2f|%5c|\\/i.test(path)) {
      void reply.callNotFound();
      return;
    }
    done();
  });

  // /m/ itself must not be cached; hashed assets never change; the Quran files are plain-named,
  // so they are revalidated daily rather than treated as immutable.
  app.register(fastifyStatic, {
    root: d.dir,
    prefix: '/m/',
    decorateReply: false,
    index: false,
    preCompressed: true,
    cacheControl: false,
    lastModified: true,
    allowedPath: (p) => p === '/' || p === '/index.html' || p.startsWith('/assets/') || p.startsWith('/quran/'),
    setHeaders: (res, path) => {
      const rel = relative(d.dir, path);
      res.setHeader(
        'cache-control',
        rel.startsWith('assets/')
          ? `public, max-age=${YEAR_MS / 1000}, immutable`
          : rel.startsWith('quran/')
            ? `public, max-age=${DAY_MS / 1000}`
            : 'no-cache',
      );
    },
  });
  app.get('/m', (_req, reply) => reply.redirect('/m/', 301));
  // The directory index does not combine with preCompressed (a browser's Accept-Encoding made /m/ a 404),
  // so /m/ picks the .br/.gz sibling of index.html itself.
  app.get('/m/', async (req, reply) => {
    const ae = String(req.headers['accept-encoding'] ?? '');
    reply.header('cache-control', 'no-cache').header('vary', 'accept-encoding').type('text/html; charset=utf-8');
    for (const [enc, ext] of [['br', '.br'], ['gzip', '.gz']] as const) {
      if (enc === 'gzip' ? !acceptsGzip(ae) : !/(^|,)\s*br\s*(;|,|$)/i.test(ae)) continue;
      const body = await readFile(join(d.dir, `index.html${ext}`)).catch(() => null);
      if (body) return reply.header('content-encoding', enc).send(body);
    }
    return reply.send(await readFile(join(d.dir, 'index.html')).catch(() => null) ?? reply.callNotFound());
  });
  app.get('/', (_req, reply) => reply.redirect('/m/', 302));

  app.register(fastifyStatic, {
    root: d.quranAudioDir,
    prefix: '/quran-audio/',
    decorateReply: false,
    maxAge: YEAR_MS,
    immutable: true,
  });

  let counted: { at: number; reciter: string | null } | null = null;
  app.get('/api/quran-audio', async (_req, reply) => {
    const now = Date.now();
    if (!counted || now - counted.at > COUNT_TTL_MS) {
      const files = await readdir(join(d.quranAudioDir, d.reciter)).catch(() => []);
      const n = files.filter((f) => /^\d{6}\.mp3$/.test(f)).length;
      counted = { at: now, reciter: n >= QURAN_AYAH_COUNT ? d.reciter : null };
    }
    return reply.header('cache-control', 'no-cache').send({ reciter: counted.reciter });
  });
}
