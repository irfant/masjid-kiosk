import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AYAH_COUNTS, parseSurahs, run } from '../src/quran-audio';
import { tempDir } from './helpers';

/** A file the size of a short recitation that starts with an ID3 header; `seed` makes each one distinct. */
const mp3 = (seed: number, size = 4096): Buffer => {
  const b = Buffer.alloc(size, seed & 0xff);
  b.write('ID3', 0, 'latin1');
  return b;
};

type Seen = { url: string; range: string | undefined };
let server: Server | undefined;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())).then(() => (server = undefined)));

async function serve(handler: (req: IncomingMessage, res: ServerResponse, seen: Seen[]) => void): Promise<{ base: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  server = createServer((req, res) => {
    seen.push({ url: req.url!, range: req.headers.range });
    handler(req, res, seen);
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const { port } = server.address() as { port: number };
  return { base: `http://127.0.0.1:${port}/data`, seen };
}

/** Serves `/data/<reciter>/SSSAAA.mp3` from a body function, honouring Range like everyayah's nginx does. */
const fileServer = (body: (name: string) => Buffer | null) => (req: IncomingMessage, res: ServerResponse) => {
  const name = req.url!.split('/').pop()!;
  const buf = body(name);
  if (!buf) return void res.writeHead(404, { 'content-type': 'text/html' }).end('<html>not found</html>');
  const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
  if (m) {
    const from = Number(m[1]);
    res.writeHead(206, { 'content-range': `bytes ${from}-${buf.length - 1}/${buf.length}`, 'content-type': 'audio/mpeg' }).end(buf.subarray(from));
  } else {
    res.writeHead(200, { 'content-type': 'audio/mpeg' }).end(buf);
  }
};

const lines: string[] = [];
const io = { out: (s: string) => void lines.push(s), err: (s: string) => void lines.push(s), backoffMs: 1 };
const names = (dir: string) => readdirSync(dir).sort();

describe('masjid-quran-audio fetch', () => {
  it('knows the ayah count of every surah', () => {
    expect(AYAH_COUNTS).toHaveLength(114);
    expect(AYAH_COUNTS.reduce((a, b) => a + b, 0)).toBe(6236);
    expect(parseSurahs('1,112-114')).toEqual([1, 112, 113, 114]);
    expect(parseSurahs(undefined)).toHaveLength(114);
    for (const bad of ['0', '115', '3-1', 'x', '1,,2', '']) expect(() => parseSurahs(bad), bad).toThrow();
  });

  it('downloads requested surahs', async () => {
    const { base, seen } = await serve(fileServer((n) => mp3(Number(n.slice(0, 3)))));
    const dir = tempDir();
    const code = await run(['fetch', '--reciter', 'Test_64kbps', '--surahs', '1,112-114', '--base', base, '--dir', dir], io);
    expect(code).toBe(0);
    const want = [1, 112, 113, 114].flatMap((s) => Array.from({ length: AYAH_COUNTS[s - 1]! }, (_, i) => `${String(s).padStart(3, '0')}${String(i + 1).padStart(3, '0')}.mp3`)).sort();
    expect(names(join(dir, 'Test_64kbps'))).toEqual(want);
    expect(want).toHaveLength(7 + 4 + 5 + 6);
    expect(readFileSync(join(dir, 'Test_64kbps', '112001.mp3')).equals(mp3(112))).toBe(true);
    expect(seen).toHaveLength(want.length);
    expect(seen[0]!.url.startsWith('/data/Test_64kbps/')).toBe(true);
    // progress is counts only: no file names, no URLs
    expect(lines.join('\n')).toMatch(/22\/22/);
    expect(lines.join('\n')).not.toMatch(/\.mp3|http/);
  });

  it('resumes a .part with Range', async () => {
    const full = mp3(7, 5000);
    const { base, seen } = await serve(fileServer(() => full));
    const dir = tempDir();
    mkdirSync(join(dir, 'R'));
    writeFileSync(join(dir, 'R', '103002.mp3.part'), full.subarray(0, 2000));
    expect(await run(['fetch', '--reciter', 'R', '--surahs', '103', '--base', base, '--dir', dir], io)).toBe(0);
    expect(seen).toHaveLength(3);
    expect(seen.find((s) => s.url === '/data/R/103002.mp3')!.range).toBe('bytes=2000-');
    expect(seen.find((s) => s.url === '/data/R/103001.mp3')!.range).toBeUndefined();
    expect(readFileSync(join(dir, 'R', '103002.mp3')).equals(full)).toBe(true);
    expect(names(join(dir, 'R'))).toEqual(['103001.mp3', '103002.mp3', '103003.mp3']); // no .part left
  });

  it('starts over when the server ignores Range (200) or refuses it (416)', async () => {
    const full = mp3(9, 3000);
    let mode: 'ignore' | '416' = 'ignore';
    const { base } = await serve((req, res) => {
      if (req.headers.range && mode === '416') return void res.writeHead(416).end();
      res.writeHead(200, { 'content-type': 'audio/mpeg' }).end(full);
    });
    for (mode of ['ignore', '416'] as const) {
      const dir = tempDir();
      mkdirSync(join(dir, 'R'));
      writeFileSync(join(dir, 'R', '103001.mp3.part'), Buffer.concat([full, full])); // junk, longer than the file
      expect(await run(['fetch', '--reciter', 'R', '--surahs', '103', '--base', base, '--dir', dir], io), mode).toBe(0);
      expect(readFileSync(join(dir, 'R', '103001.mp3')).equals(full), mode).toBe(true);
    }
  });

  it('rejects an HTML error page saved as mp3', async () => {
    // a captive-portal style page: HTTP 200, bigger than 1 KB, not audio
    const html = Buffer.from(`<html><body>${'x'.repeat(3000)}</body></html>`);
    const tiny = Buffer.from('ID3 but tiny');
    const { base } = await serve(fileServer((n) => (n === '103001.mp3' ? html : n === '103002.mp3' ? tiny : mp3(1))));
    const dir = tempDir();
    lines.length = 0;
    const code = await run(['fetch', '--reciter', 'R', '--surahs', '103', '--base', base, '--dir', dir], io);
    expect(code).not.toBe(0);
    expect(names(join(dir, 'R'))).toEqual(['103003.mp3']); // the bad ones leave neither a file nor a .part
    expect(lines.join('\n')).toMatch(/2 failed/);
  });

  it('restarts when a 206 starts at a different offset than the .part', async () => {
    const full = mp3(4, 5000);
    const { base } = await serve((req, res) => {
      if (req.headers.range) return void res.writeHead(206, { 'content-range': `bytes 0-${full.length - 1}/${full.length}` }).end(full);
      res.writeHead(200).end(full);
    });
    const dir = tempDir();
    mkdirSync(join(dir, 'R'));
    writeFileSync(join(dir, 'R', '103001.mp3.part'), full.subarray(0, 1500));
    expect(await run(['fetch', '--reciter', 'R', '--surahs', '103', '--base', base, '--dir', dir], io)).toBe(0);
    expect(readFileSync(join(dir, 'R', '103001.mp3')).equals(full)).toBe(true);
    expect(names(join(dir, 'R'))).toEqual(['103001.mp3', '103002.mp3', '103003.mp3']);
  });

  it('breaks failures down by cause, counts only', async () => {
    const html = Buffer.from(`<html>${'x'.repeat(3000)}</html>`);
    const { base } = await serve((req, res) => {
      const n = req.url!.split('/').pop()!;
      if (n === '103001.mp3') return void res.writeHead(200).end(html); // not an MP3
      if (n === '103002.mp3') return void res.writeHead(204).end(); // HTTP status
      /* 103003 never answers: timeout */
    });
    const dir = tempDir();
    lines.length = 0;
    expect(await run(['fetch', '--reciter', 'R', '--surahs', '103', '--base', base, '--dir', dir], { ...io, timeoutMs: 40 })).toBe(1);
    expect(lines.join('\n')).toContain('failures: 1 HTTP status, 1 not an MP3, 1 timeout, 0 network');
    // nothing but counts: no names or URLs
    expect(lines.join('\n')).not.toMatch(/\.mp3|http:/);
    // a server that is not there is a network failure
    await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    lines.length = 0;
    expect(await run(['fetch', '--reciter', 'R', '--surahs', '112', '--base', 'http://127.0.0.1:1/data', '--dir', tempDir()], io)).toBe(1);
    expect(lines.join('\n')).toContain('failures: 0 HTTP status, 0 not an MP3, 0 timeout, 4 network');
  });

  it('refuses a non-audio status and retries a server error', async () => {
    let hits = 0;
    const { base } = await serve((req, res) => {
      if (req.url!.endsWith('103001.mp3') && ++hits < 3) return void res.writeHead(503).end();
      if (req.url!.endsWith('103002.mp3')) return void res.writeHead(204).end();
      res.writeHead(200).end(mp3(3));
    });
    const dir = tempDir();
    const code = await run(['fetch', '--reciter', 'R', '--surahs', '103', '--base', base, '--dir', dir], io);
    expect(code).not.toBe(0);
    expect(hits).toBe(3);
    expect(names(join(dir, 'R'))).toEqual(['103001.mp3', '103003.mp3']);
  });

  it('second run downloads nothing', async () => {
    const { base, seen } = await serve(fileServer(() => mp3(5)));
    const dir = tempDir();
    const argv = ['fetch', '--reciter', 'R', '--surahs', '112-114', '--base', base, '--dir', dir];
    expect(await run(argv, io)).toBe(0);
    const first = seen.length;
    expect(first).toBe(15);
    lines.length = 0;
    expect(await run(argv, io)).toBe(0);
    expect(seen).toHaveLength(first);
    expect(lines.join('\n')).toMatch(/0 downloaded, 15 already present/);
    // a damaged earlier file is fetched again
    writeFileSync(join(dir, 'R', '114001.mp3'), 'oops');
    expect(await run(argv, io)).toBe(0);
    expect(seen).toHaveLength(first + 1);
    expect(statSync(join(dir, 'R', '114001.mp3')).size).toBe(4096);
  });

  it('downloads three at a time', async () => {
    let live = 0;
    let peak = 0;
    const { base } = await serve((_req, res) => {
      peak = Math.max(peak, ++live);
      setTimeout(() => {
        live--;
        res.writeHead(200).end(mp3(2));
      }, 20);
    });
    expect(await run(['fetch', '--reciter', 'R', '--surahs', '1', '--base', base, '--dir', tempDir()], io)).toBe(0);
    expect(peak).toBe(3);
  });

  it('rejects bad arguments without touching the disk', async () => {
    const dir = tempDir();
    for (const argv of [['fetch', '--reciter', '../x', '--dir', dir], ['fetch', '--surahs', '999', '--dir', dir], ['nope'], ['fetch', '--wat'], ['fetch', '--base', 'file:///etc', '--dir', dir]]) {
      lines.length = 0;
      expect(await run(argv, io), argv.join(' ')).toBe(2);
      expect(lines.length).toBeGreaterThan(0);
    }
    expect(readdirSync(dir)).toEqual([]);
  });
});
