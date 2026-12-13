// masjid-quran-audio: downloads the per-ayah recitation (everyayah.com) onto the hub, so phones can play it
// from the mosque's own Wi-Fi. Resumable, 3 files at a time, and it only keeps what is really an MP3.
//
//   masjid-quran-audio fetch [--reciter Alafasy_64kbps] [--surahs 1,112-114] [--dir DIR] [--base URL]
//
// Files land in <dir>/<reciter>/SSSAAA.mp3. --dir defaults to $MASJID_QURAN_AUDIO_DIR, else
// /var/lib/masjid/quran-audio. --base is a test hook (the default is https://everyayah.com/data).
import { createWriteStream, realpathSync } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

/** Ayahs in each of the 114 surahs (6,236 in all); the hub only offers recitation once it holds every one. */
export const AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6
];

const DEFAULT_BASE = 'https://everyayah.com/data';
const DEFAULT_RECITER = 'Alafasy_64kbps';
const DEFAULT_DIR = '/var/lib/masjid/quran-audio';
const PARALLEL = 3;
const ATTEMPTS = 4;
const REQUEST_TIMEOUT_MS = 60_000;
/** A real recitation is tens of KB; anything this small is an error page or a stub. */
const MIN_BYTES = 1024;

export type Io = { out: (line: string) => void; err: (line: string) => void; backoffMs?: number; timeoutMs?: number };

/** Why a file did not arrive: an HTTP status other than 200/206, bytes that are not an MP3, a stalled request, or no connection. */
type Cause = 'http' | 'notMp3' | 'timeout' | 'network';
class Failure extends Error {
  constructor(
    readonly cause_: Cause,
    message: string,
    readonly permanent = false,
  ) {
    super(message);
  }
}

/** "1,112-114" as [1, 112, 113, 114]; undefined means every surah. Throws on anything else. */
export function parseSurahs(spec: string | undefined): number[] {
  if (spec === undefined) return AYAH_COUNTS.map((_, i) => i + 1);
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(part.trim());
    const from = m ? Number(m[1]) : 0;
    const to = m?.[2] ? Number(m[2]) : from;
    if (!m || from < 1 || to > 114 || to < from) throw new Error(`bad --surahs entry '${part}': use numbers 1-114 or ranges such as 112-114`);
    for (let s = from; s <= to; s++) out.add(s);
  }
  return [...out].sort((a, b) => a - b);
}

const pad3 = (n: number) => String(n).padStart(3, '0');

/** True when the bytes start like an MP3: an ID3 tag or an MPEG audio frame sync. */
export function looksLikeMp3(head: Uint8Array): boolean {
  if (head.length >= 3 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return true;
  return head.length >= 2 && head[0] === 0xff && (head[1]! & 0xe0) === 0xe0;
}

/** A finished file is kept only when it is big enough and starts like an MP3. */
async function validFile(path: string): Promise<boolean> {
  try {
    if ((await stat(path)).size <= MIN_BYTES) return false;
    const fh = await open(path, 'r');
    try {
      const buf = Buffer.alloc(3);
      const { bytesRead } = await fh.read(buf, 0, 3, 0);
      return looksLikeMp3(buf.subarray(0, bytesRead));
    } finally {
      await fh.close();
    }
  } catch {
    return false;
  }
}

/** One attempt: resume `part` with a Range request when there is one, and leave the complete bytes in it. */
async function attempt(url: string, part: string, timeoutMs: number): Promise<void> {
  let have = await stat(part).then((s) => s.size, () => 0);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { headers: have > 0 ? { range: `bytes=${have}-` } : {}, signal: ac.signal, redirect: 'follow' });
    } catch (e) {
      throw new Failure(ac.signal.aborted ? 'timeout' : 'network', (e as Error).message);
    }
    if (res.status === 416) {
      // Our partial file does not fit the server's: start again from nothing.
      await rm(part, { force: true });
      throw new Failure('http', '416: restarting');
    }
    if (res.status !== 200 && res.status !== 206) {
      await res.body?.cancel().catch(() => {});
      throw new Failure('http', `HTTP ${res.status}`, res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429);
    }
    // A 200 means the server ignored the Range header and sent the whole file. A 206 must carry on from where the .part
    // ends; from anywhere else the bytes would not join up, so the .part goes and the next attempt starts clean.
    if (res.status === 206) {
      const from = Number(/^bytes (\d+)-/.exec(res.headers.get('content-range') ?? '')?.[1] ?? -1);
      if (from !== have) {
        await res.body?.cancel().catch(() => {});
        await rm(part, { force: true });
        throw new Failure('http', 'unexpected Content-Range');
      }
    } else have = 0;
    if (!res.body) throw new Failure('network', 'empty body');
    try {
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(part, { flags: have > 0 ? 'a' : 'w' }), { signal: ac.signal });
    } catch (e) {
      throw new Failure(ac.signal.aborted ? 'timeout' : 'network', (e as Error).message);
    }
    if (!(await validFile(part))) {
      await rm(part, { force: true });
      throw new Failure('notMp3', 'not an MP3');
    }
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Downloads one file with retries and backoff. Resolves null when `dest` is in place, else why the last attempt failed. */
async function download(url: string, dest: string, io: Io): Promise<Cause | null> {
  const part = `${dest}.part`;
  let cause: Cause = 'network';
  for (let i = 0; i < ATTEMPTS; i++) {
    try {
      await attempt(url, part, io.timeoutMs ?? REQUEST_TIMEOUT_MS);
      await rename(part, dest);
      return null;
    } catch (e) {
      if (e instanceof Failure) {
        cause = e.cause_;
        if (e.permanent) break;
      }
      if (i < ATTEMPTS - 1) await sleep((io.backoffMs ?? 1000) * 2 ** i);
    }
  }
  // A .part that is only a stopped download stays for the next run to resume; one that failed validation is gone already.
  return cause;
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

const USAGE = 'usage: masjid-quran-audio fetch [--reciter Alafasy_64kbps] [--surahs 1,112-114] [--dir DIR]';

/** The CLI. Returns the exit code: 0 when every requested file is present, 1 when some are not, 2 for a bad command. */
export async function run(argv: string[], io: Io, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [cmd, ...args] = argv;
  if (cmd === '--help' || cmd === '-h') {
    io.out(USAGE);
    return 0;
  }
  if (cmd !== 'fetch') {
    io.err(USAGE);
    return 2;
  }
  let surahs: number[];
  let base: string;
  let reciter: string;
  let dir: string;
  try {
    const known = new Set(['--reciter', '--surahs', '--dir', '--base']);
    for (let i = 0; i < args.length; i += 2) {
      if (!known.has(args[i]!)) throw new Error(`unknown option '${args[i]}'`);
      if (args[i + 1] === undefined) throw new Error(`${args[i]} needs a value`);
    }
    surahs = parseSurahs(flag(args, '--surahs'));
    reciter = flag(args, '--reciter') ?? (env.MASJID_QURAN_RECITER?.trim() || DEFAULT_RECITER);
    // The reciter becomes a directory and a URL segment: letters, digits, dot, dash and underscore only.
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(reciter) || reciter.includes('..')) throw new Error(`bad --reciter '${reciter}'`);
    base = (flag(args, '--base') ?? DEFAULT_BASE).replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s]+$/i.test(base)) throw new Error('--base must be an http(s) URL');
    dir = resolve(flag(args, '--dir') ?? (env.MASJID_QURAN_AUDIO_DIR?.trim() || DEFAULT_DIR));
  } catch (e) {
    io.err(`masjid-quran-audio: ${(e as Error).message}\n${USAGE}`);
    return 2;
  }

  const target = join(dir, reciter);
  await mkdir(target, { recursive: true });
  const jobs = surahs.flatMap((s) => Array.from({ length: AYAH_COUNTS[s - 1]! }, (_, i) => `${pad3(s)}${pad3(i + 1)}.mp3`));
  const total = jobs.length;
  let present = 0;
  let downloaded = 0;
  let failed = 0;
  const causes: Record<Cause, number> = { http: 0, notMp3: 0, timeout: 0, network: 0 };
  const progress = () => io.out(`${present + downloaded + failed}/${total} files (${downloaded} downloaded, ${present} already present, ${failed} failed)`);
  const next = jobs[Symbol.iterator]();
  const worker = async () => {
    for (let r = next.next(); !r.done; r = next.next()) {
      const name = r.value;
      const dest = join(target, name);
      if (await validFile(dest)) present++;
      else {
        const cause = await download(`${base}/${reciter}/${name}`, dest, io);
        if (cause === null) downloaded++;
        else {
          failed++;
          causes[cause]++;
        }
      }
      if ((present + downloaded + failed) % 100 === 0) progress();
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  progress();
  io.out(`${downloaded} downloaded, ${present} already present, ${failed} failed`);
  if (failed) io.out(`failures: ${causes.http} HTTP status, ${causes.notMp3} not an MP3, ${causes.timeout} timeout, ${causes.network} network`);
  return failed === 0 ? 0 : 1;
}

// Run as a program (the bundle's dist/quran-audio.js), but not when a test imports it.
const isMain = (): boolean => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (isMain()) {
  run(process.argv.slice(2), { out: (s) => console.log(s), err: (s) => console.error(s) }).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`masjid-quran-audio: ${(e as Error).message}`);
      process.exit(1);
    },
  );
}
