#!/usr/bin/env node
// Builds the snapshot and media for the 7-day soak (git-ignored output; never commit it):
//   <out>/current.json   the sample snapshot with content dated from "now": sermon on the coming
//                        Friday, events over the next weeks, announcements with no expiry, and a
//                        photo rotation of 30 images (1920 px wide) plus one video slide
//   <out>/media/         photo-01.jpg .. photo-30.jpg (the 5 fixture photos under distinct names,
//                        so the renderer decodes 30 different images) and sample.mp4
// Needs ffmpeg and fixtures/media/generated/sample.mp4 (run make-sample-media.sh first).
//   node make-soak-snapshot.mjs [--out <dir>] [--photos <n>] [--dry-run]
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const FIXTURES = resolve(HERE, '../../fixtures');
const DAY = 86_400_000;

/** The mosque-local calendar date (YYYY-MM-DD) at `instant`. */
function localDate(instant, tz) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(instant);
  const get = (t) => p.find((x) => x.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (ymd) => new Date(`${ymd}T12:00:00Z`).getUTCDay();

/** "+07:00" for the zone at `instant` (Indonesian zones have no DST). */
function offsetOf(instant, tz) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((x) => x.type === 'timeZoneName').value; // "GMT+07:00" or "GMT"
  return name === 'GMT' ? '+00:00' : name.slice(3);
}

/**
 * Pure: the soak snapshot for `now`, built on `base` (fixtures/sample-snapshot.json).
 * Returns the snapshot and the list of photo files it expects in the media dir.
 */
export function buildSoakSnapshot(base, now, photoCount = 30) {
  const s = structuredClone(base);
  const tz = s.mosque.timezone;
  const today = localDate(now, tz);
  const off = offsetOf(now, tz);
  s.version = Math.floor(now.getTime() / 1000);

  // The coming Friday (today if it is Friday).
  const friday = addDays(today, (5 - weekday(today) + 7) % 7);
  if (s.content.sermon) s.content.sermon.date = friday;

  const titles = s.content.events.map((e) => ({ title: e.title, place: e.place }));
  s.content.events = [3, 10, 17, 24].map((d, i) => ({
    start: `${addDays(today, d)}T${i % 2 ? '19:30' : '08:00'}:00${off}`,
    ...titles[i % titles.length],
  }));

  s.content.announcements = s.content.announcements.map(({ text, screens }) => ({ text, screens }));

  // News windows would expire during a long soak, like announcements.
  s.content.news = s.content.news.map(({ text }) => ({ text }));

  const sources = base.content.photos.filter((p) => (p.kind ?? 'image') === 'image');
  const photos = [];
  const files = [];
  for (let i = 0; i < photoCount; i++) {
    const src = sources[i % sources.length];
    const file = `photo-${String(i + 1).padStart(2, '0')}.jpg`;
    files.push({ file, from: src.file });
    photos.push({ ...src, kind: 'image', file });
  }
  // Early in the rotation so the video is on screen within the first minute.
  photos.splice(3, 0, {
    kind: 'video',
    file: 'sample.mp4',
    phone: 'sample-phone.mp4',
    name: 'Video uji / Test video',
    place: { id: 'Pola uji', en: 'Test pattern' },
    credit: 'masjid-kiosk',
    licence: 'CC0-1.0',
  });
  s.content.photos = photos;
  return { snapshot: s, files };
}

function main(argv) {
  let out = join(FIXTURES, 'media/generated/soak');
  let count = 30;
  let dry = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') out = resolve(argv[++i] ?? '');
    else if (a === '--photos') count = Number(argv[++i]);
    else if (a === '--dry-run') dry = true;
    else if (a === '-h' || a === '--help') {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).join('\n'));
      return 0;
    } else {
      console.error(`make-soak-snapshot: unknown argument: ${a}`);
      return 1;
    }
  }
  if (!Number.isInteger(count) || count < 1) {
    console.error('make-soak-snapshot: --photos needs a positive integer');
    return 1;
  }
  const base = JSON.parse(readFileSync(join(FIXTURES, 'sample-snapshot.json'), 'utf8'));
  const { snapshot, files } = buildSoakSnapshot(base, new Date(), count);
  const video = join(FIXTURES, 'media/generated/sample.mp4');
  if (dry) {
    console.log(`[dry-run] would write ${join(out, 'current.json')} (version ${snapshot.version})`);
    console.log(`[dry-run] would write ${files.length} images (1920 px) and sample.mp4 to ${join(out, 'media')}`);
    return 0;
  }
  if (!existsSync(video)) {
    console.error(`make-soak-snapshot: ${video} not found; run devices/hardware-test/make-sample-media.sh first`);
    return 1;
  }
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch {
    console.error('make-soak-snapshot: ffmpeg not found (brew install ffmpeg / apt install ffmpeg)');
    return 1;
  }
  const media = join(out, 'media');
  mkdirSync(media, { recursive: true });
  for (const { file, from } of files) {
    const dst = join(media, file);
    // Re-encoded per name, so no two files are byte-identical.
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', join(FIXTURES, 'media', from),
      '-vf', 'scale=1920:-2', '-q:v', '3', '-metadata', `comment=${file}`, `${dst}.part.jpg`]);
    renameSync(`${dst}.part.jpg`, dst);
  }
  copyFileSync(video, join(media, 'sample.mp4'));
  writeFileSync(join(out, 'current.json'), `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`wrote ${join(out, 'current.json')} (version ${snapshot.version}) and ${files.length + 1} media files in ${media}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
