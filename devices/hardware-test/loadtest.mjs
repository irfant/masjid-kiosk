#!/usr/bin/env node
// Load test for the hub: N phones browsing + M phones streaming the prayer-hall audio.
//
//   node loadtest.mjs --hub http://192.168.50.1 --phones 100 --audio 30 --minutes 30
//
//   --hub <url>          hub base URL (required unless --dry-run)
//   --phones <n>         browsing phones, autocannon connections        (default 100)
//   --audio <n>          concurrent streaming clients                   (default 30)
//   --minutes <n>        duration, fractions allowed (0.5 = 30 s)       (default 30)
//   --phone-rps <n>      max requests per second per phone, integer >= 1 (default 1; autocannon's
//                        per-connection rate is a whole-number cap, so this is a stress upper bound
//                        compared with a real phone). Total load = phones x rps.
//   --photo <path>       photo URL path to fetch                        (default /media/istiqlal.jpg)
//   --audio-path <path>  MP3 URL path on the hub                        (default /media/generated/sample.mp3;
//                        generate with make-sample-media.sh and copy fixtures/media/generated to the hub's media dir)
//   --bitrate <kbps>     audio bitrate, sets the real-time pace         (default 64 => 8000 bytes/s)
//   --profile <name>     tv (default) or phone, see below
//   --revalidate-s <n>   phone profile: seconds between a phone's snapshot revalidations (default 300)
//   --dry-run            print the plan as JSON and exit; no network
//
// Browsing phones (profile tv) request /tv, /api/snapshot and the photo in rotation. Streaming clients
// fetch the MP3 in 1-second Range chunks (8000 B at 64 kbps), like a phone playing it in real time.
//
// Profile phone models worshippers on the hotspot. Each of --phones simulated phones loads /m/ and every
// asset it names (script, styles, fonts), then /api/snapshot, then one random surah file
// (/m/quran/surah/NNN.json), and revalidates /api/snapshot with If-None-Match (the ETag it got) every
// --revalidate-s seconds; the hub must answer 304. Phones start spread over the first seconds. 30% of
// phones also stream a recording or recitation: --audio defaults to 30% of --phones, and those clients
// fetch --audio-path in Range chunks as above. The summary has the same shape: p95 latency and errors.
// Prints one JSON object. Exit code 0 only if p95 < 500 ms and there were 0 errors.
import { parseArgs } from 'node:util';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const P95_LIMIT_MS = 500;
export const PROFILES = ['tv', 'phone'];
/** The share of phones that stream a recording or recitation (profile phone). */
export const STREAM_SHARE = 0.3;

export function parseOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      hub: { type: 'string' },
      phones: { type: 'string', default: '100' },
      audio: { type: 'string' },
      minutes: { type: 'string', default: '30' },
      'phone-rps': { type: 'string', default: '1' },
      photo: { type: 'string', default: '/media/istiqlal.jpg' },
      'audio-path': { type: 'string', default: '/media/generated/sample.mp3' },
      bitrate: { type: 'string', default: '64' },
      profile: { type: 'string', default: 'tv' },
      'revalidate-s': { type: 'string', default: '300' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const num = (name, min) => {
    const n = Number(values[name]);
    if (!Number.isFinite(n) || n < min) throw new Error(`--${name} must be a number >= ${min}`);
    return n;
  };
  if (!PROFILES.includes(values.profile)) throw new Error(`--profile must be one of: ${PROFILES.join(', ')}`);
  const phones = Math.floor(num('phones', 0));
  let audio;
  if (values.audio !== undefined) audio = Math.floor(num('audio', 0));
  else audio = values.profile === 'phone' ? Math.round(phones * STREAM_SHARE) : 30;
  const o = {
    profile: values.profile,
    revalidateS: Math.floor(num('revalidate-s', 1)),
    hub: values.hub?.replace(/\/+$/, ''),
    phones,
    audio,
    minutes: num('minutes', 0.01),
    phoneRps: Math.floor(num('phone-rps', 1)),
    photo: values.photo,
    audioPath: values['audio-path'],
    bitrateKbps: num('bitrate', 1),
    dryRun: values['dry-run'],
    help: values.help,
  };
  if (!o.dryRun && !o.help && !o.hub) throw new Error('--hub <url> is required');
  return o;
}

export function plan(o) {
  if (o.profile === 'phone') {
    return {
      profile: 'phone',
      hub: o.hub ?? null,
      minutes: o.minutes,
      browse: {
        connections: o.phones,
        paths: ['/m/', '/m/assets/*', '/api/snapshot', '/m/quran/surah/NNN.json'],
        revalidateEveryS: o.revalidateS,
        revalidateWith: 'If-None-Match (the ETag received), expects 304',
      },
      audio: {
        clients: o.audio,
        streamingShare: STREAM_SHARE,
        path: o.audioPath,
        chunkBytes: Math.round((o.bitrateKbps * 1000) / 8),
        chunkEveryMs: 1000,
      },
      passCriteria: { p95LatencyMsBelow: P95_LIMIT_MS, errors: 0 },
    };
  }
  return {
    hub: o.hub ?? null,
    minutes: o.minutes,
    browse: {
      connections: o.phones,
      requestsPerSecondMax: o.phones * o.phoneRps,
      perConnectionRate: o.phoneRps,
      paths: ['/tv', '/api/snapshot', o.photo],
    },
    audio: {
      clients: o.audio,
      path: o.audioPath,
      chunkBytes: Math.round((o.bitrateKbps * 1000) / 8),
      chunkEveryMs: 1000,
    },
    passCriteria: { p95LatencyMsBelow: P95_LIMIT_MS, errors: 0 },
  };
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)];
}
const round1 = (n) => Math.round(n * 10) / 10;

async function runBrowse(o, durationS) {
  if (o.phones === 0) return { requests: 0, errors: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 };
  const { default: autocannon } = await import('autocannon');
  const times = [];
  const instance = autocannon({
    url: o.hub,
    connections: o.phones,
    duration: durationS,
    timeout: 10,
    // Per-connection cap, NOT overallRate: autocannon lowers `connections` to overallRate (run.js), which
    // would turn 100 phones into 20 connections.
    connectionRate: o.phoneRps,
    requests: [{ path: '/tv' }, { path: '/api/snapshot' }, { path: o.photo }],
  });
  // autocannon's histogram has no p95, so keep each response time and compute it exactly.
  instance.on('response', (_client, _status, _bytes, ms) => times.push(ms));
  const r = await new Promise((resolve, reject) => instance.on('done', resolve).on('error', reject));
  times.sort((a, b) => a - b);
  return {
    requests: r.requests.total,
    // r.errors already includes timeouts (run.js onTimeout), so they are not added again.
    errors: r.errors + r.non2xx + (r.mismatches ?? 0),
    detail: { errors: r.errors, timeouts: r.timeouts, non2xx: r.non2xx },
    p50Ms: round1(percentile(times, 50)),
    p95Ms: round1(percentile(times, 95)),
    p99Ms: round1(percentile(times, 99)),
    reqPerSec: round1(r.requests.average),
  };
}

const ASSET_REF = /(?:src|href)="(assets\/[^"]+)"/g;
const CSS_URL = /url\(\s*["']?(\.?\/?[^"')]+\.(?:woff2|woff))["']?\s*\)/g;

/** One simulated phone: page, assets, snapshot, one surah, then ETag revalidations until `stopAt`. */
async function phoneSession(o, stopAt, stats, index) {
  const get = async (path, headers, expect) => {
    const t0 = performance.now();
    try {
      const res = await fetch(o.hub + path, { headers, signal: AbortSignal.timeout(10_000) });
      const body = Buffer.from(await res.arrayBuffer());
      stats.times.push(performance.now() - t0);
      stats.requests++;
      if (res.status !== expect) {
        stats.errors++;
        stats.firstError ??= `phone ${index}: ${path} answered ${res.status}, expected ${expect}`;
        return { res, body, ok: false };
      }
      return { res, body, ok: true };
    } catch (e) {
      stats.times.push(performance.now() - t0);
      stats.requests++;
      stats.errors++;
      stats.firstError ??= `phone ${index}: ${path}: ${e.message}`;
      return { res: null, body: Buffer.alloc(0), ok: false };
    }
  };
  await sleep(Math.random() * Math.min(10_000, Math.max(0, stopAt - performance.now()) / 2));
  if (performance.now() >= stopAt) return;

  const page = await get('/m/', {}, 200);
  if (page.ok) {
    const html = page.body.toString('utf8');
    for (const [, ref] of html.matchAll(ASSET_REF)) {
      const a = await get(`/m/${ref}`, {}, 200);
      if (a.ok && ref.endsWith('.css')) {
        for (const [, font] of a.body.toString('utf8').matchAll(CSS_URL)) await get(`/m/assets/${font.replace(/^\.?\//, '').replace(/^assets\//, '')}`, {}, 200);
      }
    }
  }
  let etag = '';
  const snap = await get('/api/snapshot', {}, 200);
  if (snap.ok) {
    etag = snap.res.headers.get('etag') ?? '';
    if (!etag) {
      stats.errors++;
      stats.firstError ??= `phone ${index}: /api/snapshot sent no ETag`;
    }
  }
  const n = String(1 + Math.floor(Math.random() * 114)).padStart(3, '0');
  await get(`/m/quran/surah/${n}.json`, {}, 200);

  while (etag) {
    const wait = Math.min(o.revalidateS * 1000, Math.max(0, stopAt - performance.now()));
    await sleep(wait);
    if (performance.now() >= stopAt) return;
    await get('/api/snapshot', { 'If-None-Match': etag }, 304);
    stats.revalidations++;
  }
}

async function runPhones(o, stopAt) {
  const stats = { times: [], requests: 0, errors: 0, revalidations: 0, firstError: undefined };
  if (o.phones === 0) return { requests: 0, errors: 0, revalidations: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 };
  await Promise.all(Array.from({ length: o.phones }, (_, i) => phoneSession(o, stopAt, stats, i)));
  stats.times.sort((a, b) => a - b);
  return {
    requests: stats.requests,
    errors: stats.errors,
    revalidations: stats.revalidations,
    p50Ms: round1(percentile(stats.times, 50)),
    p95Ms: round1(percentile(stats.times, 95)),
    p99Ms: round1(percentile(stats.times, 99)),
    ...(stats.firstError ? { firstError: stats.firstError } : {}),
  };
}

async function streamClient(o, size, stopAt, stats, index) {
  const chunk = Math.round((o.bitrateKbps * 1000) / 8);
  let pos = Math.floor(Math.random() * Math.max(1, size - chunk)); // clients are at different points of the file
  let next = performance.now() + Math.random() * 1000; // and out of phase
  while (performance.now() < stopAt) {
    const end = Math.min(pos + chunk, size) - 1;
    const t0 = performance.now();
    try {
      const res = await fetch(o.hub + o.audioPath, {
        headers: { Range: `bytes=${pos}-${end}` },
        signal: AbortSignal.timeout(10_000),
      });
      const body = await res.arrayBuffer();
      if (res.status !== 206 || body.byteLength !== end - pos + 1) {
        stats.errors++;
        stats.firstError ??= `client ${index}: status ${res.status}, ${body.byteLength} bytes for ${end - pos + 1} requested`;
      }
    } catch (e) {
      stats.errors++;
      stats.firstError ??= `client ${index}: ${e.message}`;
    }
    const ms = performance.now() - t0;
    stats.times.push(ms);
    if (ms > 1000) stats.underruns++; // a chunk took longer than the audio it carries: the phone would stutter
    pos = end + 1 >= size ? 0 : end + 1;
    next += 1000;
    await sleep(Math.max(0, next - performance.now()));
  }
}

async function runAudio(o, stopAt) {
  const stats = { times: [], errors: 0, underruns: 0, firstError: undefined };
  if (o.audio === 0) return { clients: 0, chunks: 0, errors: 0, underruns: 0, p95Ms: 0 };
  // Discover the file size with a 1-byte range request.
  const probe = await fetch(o.hub + o.audioPath, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(10_000) });
  const total = Number(/\/(\d+)$/.exec(probe.headers.get('content-range') ?? '')?.[1]);
  await probe.arrayBuffer();
  if (probe.status !== 206 || !total) {
    return {
      clients: o.audio, chunks: 0, errors: o.audio, underruns: 0, p95Ms: 0,
      firstError: `range probe of ${o.audioPath} gave status ${probe.status}, content-range ${probe.headers.get('content-range')}: is the MP3 on the hub (make-sample-media.sh)?`,
    };
  }
  await Promise.all(Array.from({ length: o.audio }, (_, i) => streamClient(o, total, stopAt, stats, i)));
  stats.times.sort((a, b) => a - b);
  return {
    clients: o.audio,
    chunks: stats.times.length,
    errors: stats.errors,
    underruns: stats.underruns,
    p95Ms: round1(percentile(stats.times, 95)),
    ...(stats.firstError ? { firstError: stats.firstError } : {}),
  };
}

export async function run(o) {
  const durationS = Math.max(1, Math.round(o.minutes * 60));
  const stopAt = performance.now() + durationS * 1000;
  const browsing = o.profile === 'phone' ? runPhones(o, stopAt) : runBrowse(o, durationS);
  const [browse, audio] = await Promise.all([browsing, runAudio(o, stopAt)]);
  const errors = browse.errors + audio.errors;
  const p95LatencyMs = Math.max(browse.p95Ms, audio.p95Ms);
  return {
    ...(o.profile === 'phone' ? { profile: 'phone' } : {}),
    hub: o.hub, phones: o.phones, audio: o.audio, minutes: o.minutes,
    p95LatencyMs, errors,
    pass: p95LatencyMs < P95_LIMIT_MS && errors === 0,
    browse, audioStreams: audio,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let o;
  try {
    o = parseOptions(process.argv.slice(2));
  } catch (e) {
    console.error(`loadtest.mjs: ${e.message}\nusage: node loadtest.mjs --hub <url> [--profile tv|phone] [--phones 100] [--audio 30] [--minutes 30] [--dry-run]`);
    process.exit(2);
  }
  if (o.help) {
    console.log('see the header comment of loadtest.mjs');
  } else if (o.dryRun) {
    console.log(JSON.stringify({ dryRun: true, plan: plan(o) }, null, 2));
  } else {
    const result = await run(o);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.pass ? 0 : 1);
  }
}
