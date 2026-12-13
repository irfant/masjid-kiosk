import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import fastifyStatic from '@fastify/static';
import { screenStatus } from '@masjid/core';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import { acceptsGzip } from './accept-encoding';
import { localOnly } from './local-only';
import { registerPhoneRoutes, type PhoneDeps } from './phone-routes';
import type { PairingView } from './cloud/pairing';
import type { ClockService } from './clock-service';
import type { SnapshotStore } from './snapshot-store';

export function buildServer(deps: {
  store: SnapshotStore;
  clock: ClockService;
  screenDir: string;
  /** Present only when cloud features are on; without it there is no /api/pairing route. */
  pairing?: { view(): PairingView };
  /** Present only when the phone page is installed; without it Plan 1's routes are all there is. */
  phone?: PhoneDeps;
  /** `{ stream }` lets a test capture the log. Request logging stays off whatever this is. */
  logger?: boolean | { stream: NodeJS.WritableStream };
}): FastifyInstance {
  const { store, clock, screenDir } = deps;
  const app = Fastify({ logger: deps.logger ?? true, logController: new LogController({ disableRequestLogging: true }) });

  if (existsSync(screenDir)) {
    // Registers sendFile (for /tv) rooted at the screen dir; serve:false so nothing else is exposed.
    app.register(fastifyStatic, { root: screenDir, serve: false });
    if (existsSync(join(screenDir, 'assets'))) {
      app.register(fastifyStatic, { root: join(screenDir, 'assets'), prefix: '/assets/', decorateReply: false });
    }
    app.get('/tv', (_req, reply) => reply.sendFile('index.html'));
  } else {
    app.get('/tv', (_req, reply) => reply.code(503).type('text/plain').send('TV page not installed'));
  }
  app.register(fastifyStatic, { root: store.mediaDir(), prefix: '/media/', decorateReply: false });

  if (deps.phone) registerPhoneRoutes(app, deps.phone);

  // The serialized and gzipped body is made once per loaded snapshot; the ETag is its version.
  let encoded: { snap: object; etag: string; json: string; gz: Buffer } | null = null;
  app.get('/api/snapshot', (req, reply) => {
    const s = store.current();
    if (!s) return reply.code(204).send();
    if (encoded?.snap !== s) {
      const json = JSON.stringify(s);
      // The tag is the content's hash: a version number alone repeats across mosques and dev edits.
      encoded = { snap: s, etag: `"${createHash('sha256').update(json).digest('base64url').slice(0, 16)}"`, json, gz: gzipSync(json) };
    }
    reply.header('etag', encoded.etag).header('cache-control', 'no-cache').header('vary', 'accept-encoding');
    const inm = req.headers['if-none-match'];
    if (inm && inm.split(',').some((t) => t.trim().replace(/^W\//, '') === encoded!.etag)) return reply.code(304).send();
    reply.type('application/json; charset=utf-8');
    if (acceptsGzip(String(req.headers['accept-encoding'] ?? ''))) {
      return reply.header('content-encoding', 'gzip').send(encoded.gz);
    }
    return reply.send(encoded.json);
  });
  app.get('/api/version', () => ({ version: store.version() }));
  app.get('/api/time', () => ({ now: clock.now().toISOString(), clock: clock.assessment() }));
  app.get('/api/quiet', () => {
    // An untrusted clock cannot rule out a prayer in progress, so the nightly restart must not run.
    if (clock.assessment().state === 'untrusted') return { quiet: true };
    const s = store.current();
    return { quiet: s !== null && screenStatus(s, clock.now()).mode === 'quiet' };
  });

  if (deps.pairing) {
    const pairing = deps.pairing;
    app.get('/api/pairing', { preHandler: localOnly() }, (_req, reply) => reply.header('cache-control', 'no-store').send(pairing.view()));
  }

  return app;
}
