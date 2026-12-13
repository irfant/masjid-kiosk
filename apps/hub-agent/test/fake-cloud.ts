import { createHash } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach } from 'vitest';

/** An in-test stand-in for the dashboard's device API plus storage. */
export type FakeCloud = {
  app: FastifyInstance;
  url: string;
  token: string;
  /** Set by tests. */
  pair: { state: 'pending' | 'expired' | 'paired'; tokenOnce: boolean; codes: number };
  version: number;
  snapshot: unknown;
  files: Map<string, Buffer>;
  /** Files whose download should fail after this many bytes are sent. */
  dropAfter: Map<string, number>;
  ignoreRange: boolean;
  force416: boolean;
  ackFails: boolean;
  /** Answers every request with this status (and Retry-After) when set. */
  failAll: { status: number; retryAfter?: number } | null;
  /** Answers ack with this status when set. */
  ackStatus: number | null;
  corrupt: Set<string>;
  rangeHeaders: string[];
  unauthorized: boolean;
  /** Answers the device API with a proxy-style 401 (HTML body, not the API's JSON) when set. */
  proxy401: boolean;
  /** The version file answers with this status when set. */
  versionFileStatus: number | null;
  /** Extra fields in sync and heartbeat answers (versionUrl, screenKey) when set. */
  placement: Record<string, unknown> | null;
  /** The screen key handed over with the token. */
  pairScreenKey: string | null;
  calls: string[];
  /** Paths of version-file reads. */
  versionReads: string[];
  acks: number[];
  heartbeats: any[];
  authHeaders: Array<string | undefined>;
};

export const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

const open: FastifyInstance[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

export async function fakeCloud(): Promise<FakeCloud> {
  const app = Fastify({ logger: false });
  open.push(app);
  const c = {
    app,
    url: '',
    token: 'tok-secret-abcdefghijklmnopqrstuvwxyz0123456789',
    pair: { state: 'pending', tokenOnce: true, codes: 0 },
    version: 1,
    snapshot: null,
    files: new Map(),
    dropAfter: new Map(),
    ignoreRange: false,
    force416: false,
    ackFails: false,
    failAll: null,
    ackStatus: null,
    corrupt: new Set(),
    rangeHeaders: [],
    unauthorized: false,
    proxy401: false,
    versionFileStatus: null,
    placement: null,
    pairScreenKey: 'women',
    calls: [],
    versionReads: [],
    acks: [],
    heartbeats: [],
    authHeaders: [],
  } as FakeCloud;

  app.addHook('onRequest', async (_req, reply) => {
    if (!c.failAll) return;
    if (c.failAll.retryAfter) reply.header('retry-after', String(c.failAll.retryAfter));
    return reply.code(c.failAll.status).send({});
  });
  app.post('/api/device/pair/start', async () => {
    c.pair.codes++;
    return {
      deviceId: 'dev-1',
      pairingSecret: 'secret-1',
      code: 'ABC234',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
  });
  app.post('/api/device/pair/status', async () => {
    if (c.pair.state !== 'paired') return { state: c.pair.state };
    const base = { state: 'paired' };
    if (!c.pair.tokenOnce) return base;
    c.pair.tokenOnce = false;
    return { ...base, token: c.token, mosqueId: 'm-1', versionUrl: `${c.url}/v/key.json`, screenKey: c.pairScreenKey };
  });
  const versionFile = async (req: any, reply: any) => {
    c.versionReads.push(req.url);
    if (c.versionFileStatus) return reply.code(c.versionFileStatus).send('nope');
    return reply.header('cache-control', 'no-cache').send({ version: c.version });
  };
  app.get('/v/key.json', versionFile);
  app.get('/v2/key.json', versionFile);
  const auth = (req: any, reply: any): boolean => {
    c.authHeaders.push(req.headers.authorization);
    if (c.proxy401) {
      reply.code(401).type('text/html').send('<h1>Authentication required</h1>');
      return false;
    }
    if (c.unauthorized || req.headers.authorization !== `Bearer ${c.token}`) {
      reply.code(401).send({ error: 'unauthorized' });
      return false;
    }
    return true;
  };
  app.post('/api/device/sync', async (req, reply) => {
    c.calls.push('sync');
    if (!auth(req, reply)) return;
    return {
      version: c.version,
      snapshotUrl: `${c.url}/obj/snapshot.json`,
      media: [...c.files].map(([file, body]) => ({ file, sha256: sha256(body), bytes: body.length, url: `${c.url}/obj/${file}` })),
      ...c.placement,
    };
  });
  app.post('/api/device/ack', async (req, reply) => {
    if (c.ackStatus) return reply.code(c.ackStatus).send({ error: 'unauthorized' });
    if (!auth(req, reply)) return;
    if (c.ackFails) return reply.code(500).send({ error: 'boom' });
    c.acks.push((req.body as { version: number }).version);
    return { ok: true };
  });
  app.post('/api/device/heartbeat', async (req, reply) => {
    if (!auth(req, reply)) return;
    c.heartbeats.push(req.body);
    return { ok: true, ...c.placement };
  });
  app.get('/obj/snapshot.json', async (_req, reply) => reply.send(c.snapshot));
  app.get<{ Params: { file: string } }>('/obj/:file', async (req, reply) => {
    const body = c.files.get(req.params.file);
    if (!body) return reply.code(404).send();
    c.calls.push(`get:${req.params.file}`);
    const range = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
    if (req.headers.range) c.rangeHeaders.push(req.headers.range);
    if (c.force416 && req.headers.range) return reply.code(416).send();
    let out = c.corrupt.has(req.params.file) ? Buffer.alloc(body.length, 7) : body;
    let status = 200;
    if (range && !c.ignoreRange) {
      out = out.subarray(Number(range[1]));
      status = 206;
    }
    const drop = c.dropAfter.get(req.params.file);
    if (drop !== undefined) {
      // Send a short body, then kill the connection.
      reply.hijack();
      reply.raw.writeHead(status, { 'content-length': out.length });
      reply.raw.write(out.subarray(0, drop));
      setTimeout(() => reply.raw.destroy(), 10);
      return;
    }
    return reply.code(status).send(out);
  });

  await app.listen({ port: 0, host: '127.0.0.1' });
  c.url = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  return c;
}
