import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { ClockService } from '../src/clock-service';
import { loadConfig } from '../src/config';
import { QURAN_AYAH_COUNT } from '../src/phone-routes';
import { buildServer } from '../src/server';
import { SnapshotStore } from '../src/snapshot-store';
import { dataDirWithSnapshot, fakeProbe, tempDir } from './helpers';

const silent = { warn: () => {} };
const open: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

const AUDIO = Buffer.alloc(1000, 7);

async function make(opts: { phone?: boolean; fullAudio?: boolean } = {}) {
  const data = dataDirWithSnapshot();
  mkdirSync(join(data, 'media'), { recursive: true });
  const screen = tempDir();
  writeFileSync(join(screen, 'index.html'), '<html>tv</html>');
  const phoneDir = tempDir();
  mkdirSync(join(phoneDir, 'assets'));
  mkdirSync(join(phoneDir, 'quran'));
  writeFileSync(join(phoneDir, 'index.html'), '<html>phone</html>');
  writeFileSync(join(phoneDir, 'index.html.gz'), gzipSync('<html>phone</html>'));
  writeFileSync(join(phoneDir, 'index.html.br'), brotliCompressSync('<html>phone</html>'));
  writeFileSync(join(phoneDir, 'assets', 'app.ABC123.js.br'), brotliCompressSync('console.log(1)'));
  writeFileSync(join(phoneDir, 'assets', 'app.ABC123.js'), 'console.log(1)');
  writeFileSync(join(phoneDir, 'assets', 'app.ABC123.js.gz'), gzipSync('console.log(1)'));
  writeFileSync(join(phoneDir, 'quran', 'index.json'), '[]');
  writeFileSync(join(phoneDir, 'secret.txt'), 'not for phones');
  const audio = tempDir();
  mkdirSync(join(audio, 'Alafasy_64kbps'));
  writeFileSync(join(audio, 'Alafasy_64kbps', '001001.mp3'), AUDIO);
  if (opts.fullAudio) {
    for (let i = 1; i <= QURAN_AYAH_COUNT; i++) writeFileSync(join(audio, 'Alafasy_64kbps', `${String(i).padStart(6, '0')}.mp3`), '');
  }
  const store = new SnapshotStore(data, undefined, silent);
  await store.load();
  const clock = new ClockService(fakeProbe({ synced: true }), join(tempDir(), 's.json'), () => new Date('2026-11-22T05:00:00Z'), silent);
  await clock.tick();
  const cfg = loadConfig({ MASJID_PHONE_DIR: phoneDir, MASJID_QURAN_AUDIO_DIR: audio });
  const app = buildServer({
    store,
    clock,
    screenDir: screen,
    logger: false,
    ...(opts.phone === false
      ? {}
      : { phone: { dir: phoneDir, quranAudioDir: audio, reciter: cfg.quranReciter, portalUrl: cfg.portalUrl, names: new Set(cfg.hubNames) } }),
  });
  open.push(app);
  return { app, audio, store, data };
}

const HUB = { host: '10.80.0.1' };

describe('phone routes', () => {
  it('serves /m with no-cache', async () => {
    const { app } = await make();
    const moved = await app.inject({ url: '/m', headers: HUB });
    expect(moved.statusCode).toBe(301);
    expect(moved.headers.location).toBe('/m/');
    const r = await app.inject({ url: '/m/', headers: HUB });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('phone');
    expect(r.headers['cache-control']).toBe('no-cache');
    const root = await app.inject({ url: '/', headers: HUB });
    expect(root.statusCode).toBe(302);
    expect(root.headers.location).toBe('/m/');
  });

  it('serves precompressed assets with immutable caching', async () => {
    const { app } = await make();
    const gz = await app.inject({ url: '/m/assets/app.ABC123.js', headers: { ...HUB, 'accept-encoding': 'gzip' } });
    expect(gz.statusCode).toBe(200);
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gz.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(gunzipSync(gz.rawPayload).toString()).toBe('console.log(1)');
    const plain = await app.inject({ url: '/m/assets/app.ABC123.js', headers: HUB });
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body).toBe('console.log(1)');
    const q = await app.inject({ url: '/m/quran/index.json', headers: HUB });
    expect(q.headers['cache-control']).toBe('public, max-age=86400');
    expect(q.headers.etag).toBeTruthy();
    const again = await app.inject({ url: '/m/quran/index.json', headers: { ...HUB, 'if-none-match': String(q.headers.etag) } });
    expect(again.statusCode).toBe(304);
  });

  it('exposes nothing else in the phone dir', async () => {
    const { app } = await make();
    expect((await app.inject({ url: '/m/secret.txt', headers: HUB })).statusCode).toBe(404);
  });

  it('range request on quran audio returns 206', async () => {
    const { app } = await make();
    const r = await app.inject({ url: '/quran-audio/Alafasy_64kbps/001001.mp3', headers: { ...HUB, range: 'bytes=0-99' } });
    expect(r.statusCode).toBe(206);
    expect(r.rawPayload.length).toBe(100);
    expect(r.headers['cache-control']).toContain('immutable');
  });

  it('snapshot answers 304 for a matching ETag', async () => {
    const { app } = await make();
    const first = await app.inject({ url: '/api/snapshot', headers: HUB });
    expect(first.statusCode).toBe(200);
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{8,}"$/);
    const again = await app.inject({ url: '/api/snapshot', headers: { ...HUB, 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);
    expect((await app.inject({ url: '/api/snapshot', headers: { ...HUB, 'if-none-match': '"v0"' } })).statusCode).toBe(200);
    const gz = await app.inject({ url: '/api/snapshot', headers: { ...HUB, 'accept-encoding': 'gzip' } });
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(JSON.parse(gunzipSync(gz.rawPayload).toString())).toEqual(first.json());
  });

  it('quran-audio reports null when files are incomplete', async () => {
    const { app } = await make();
    expect((await app.inject({ url: '/api/quran-audio', headers: HUB })).json()).toEqual({ reciter: null });
    const full = await make({ fullAudio: true });
    expect((await full.app.inject({ url: '/api/quran-audio', headers: HUB })).json()).toEqual({ reciter: 'Alafasy_64kbps' });
    const missing = await make({ fullAudio: true });
    rmSync(join(missing.audio, 'Alafasy_64kbps', '000010.mp3'));
    expect((await missing.app.inject({ url: '/api/quran-audio', headers: HUB })).json()).toEqual({ reciter: null });
  });

  it('plan 1 routes unchanged without phone dir', async () => {
    const { app } = await make({ phone: false });
    expect((await app.inject('/tv')).statusCode).toBe(200);
    expect((await app.inject('/api/version')).json()).toEqual({ version: 1 });
    expect((await app.inject({ url: '/m/', headers: HUB })).statusCode).toBe(404);
    expect((await app.inject({ url: '/', headers: HUB })).statusCode).toBe(404);
    const captive = await app.inject({ url: '/generate_204', headers: { host: 'connectivitycheck.gstatic.com' } });
    expect(captive.statusCode).toBe(404);
  });

  it('the ETag follows the content, not just the version', async () => {
    const { app, store, data } = await make();
    const first = await app.inject({ url: '/api/snapshot', headers: HUB });
    const snap = first.json();
    const other = { ...snap, mosque: { ...snap.mosque, id: 'another-mosque', name: 'Masjid Lain' } };
    expect(other.version).toBe(snap.version);
    writeFileSync(join(data, 'current.json'), JSON.stringify(other));
    await store.load();
    const stale = await app.inject({ url: '/api/snapshot', headers: { ...HUB, 'if-none-match': String(first.headers.etag) } });
    expect(stale.statusCode).toBe(200);
    expect(stale.json().mosque.name).toBe('Masjid Lain');
    expect(stale.headers.etag).not.toBe(first.headers.etag);
  });

  it('gzip is not used when the client refuses it', async () => {
    const { app } = await make();
    for (const ae of ['gzip;q=0', 'gzip; q=0.0, br', 'identity']) {
      const r = await app.inject({ url: '/api/snapshot', headers: { ...HUB, 'accept-encoding': ae } });
      expect({ ae, enc: r.headers['content-encoding'] }).toEqual({ ae, enc: undefined });
      expect(r.json().mosque.name).toBeTruthy();
    }
    const ok = await app.inject({ url: '/api/snapshot', headers: { ...HUB, 'accept-encoding': 'br, gzip;q=0.5' } });
    expect(ok.headers['content-encoding']).toBe('gzip');
  });

  it('dot segments and encoded slashes cannot reach files outside assets and quran (real socket)', async () => {
    const { app } = await make();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as { port: number }).port;
    const get = (path: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path, headers: { host: '10.80.0.1' } }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        }).on('error', reject);
      });
    for (const path of ['/m/assets/../secret.txt', '/m/quran/..%2fsecret.txt', '/m/assets/%2e%2e/secret.txt', '/m/quran/..%5csecret.txt', '/m/../secret.txt']) {
      const r = await get(path);
      expect({ path, status: r.status, leaked: r.body.includes('not for phones') }).toEqual({ path, status: 404, leaked: false });
    }
    expect((await get('/m/assets/app.ABC123.js')).status).toBe(200);
  });

  it('serves the page and assets to a real browser (Accept-Encoding, real socket)', async () => {
    const { app } = await make();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as { port: number }).port;
    const get = (path: string, ae?: string) =>
      new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
        const headers: Record<string, string> = { host: '10.80.0.1' };
        if (ae !== undefined) headers['accept-encoding'] = ae;
        http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
        }).on('error', reject);
      });
    const BROWSER = 'gzip, deflate, br';

    const page = await get('/m/', BROWSER);
    expect(page.status).toBe(200);
    expect(page.headers['cache-control']).toBe('no-cache');
    expect(page.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(page.body).toString()).toContain('phone');
    expect((await get('/m/', 'gzip')).headers['content-encoding']).toBe('gzip');
    const plain = await get('/m/');
    expect(plain.status).toBe(200);
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body.toString()).toContain('phone');
    expect((await get('/m/index.html', BROWSER)).status).toBe(200);

    const moved = await get('/m', BROWSER);
    expect(moved.status).toBe(301);
    expect(moved.headers.location).toBe('/m/');

    const js = await get('/m/assets/app.ABC123.js', BROWSER);
    expect(js.status).toBe(200);
    expect(js.headers['content-encoding']).toBe('br');
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const q = await get('/m/quran/index.json', BROWSER);
    expect(q.status).toBe(200);
    expect(q.headers['cache-control']).toBe('public, max-age=86400');
    expect(q.headers.etag).toBeTruthy();
  });
});
