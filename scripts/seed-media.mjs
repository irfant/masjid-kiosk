#!/usr/bin/env node
// Seeds the local stack's media: uploads the five fixture photos (fixtures/media/*.jpg) as each
// seeded mosque's own media, with names, places, credits and licences from
// fixtures/sample-snapshot.json, then publishes both mosques. Safe to run again: objects of the
// right size are not uploaded twice and existing media rows are updated in place, not duplicated.
//
// Usage (stack running, apps/dashboard/.env.local present): corepack pnpm@9.15.0 seed:media
//
// Runs server-side with the service role, through the same per-owner storage keys as the
// dashboard (media/<mosque id>/<sha256>.<ext>, ruling P2-R7) and the same publisher. Local
// development only. Prints no keys.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mediaKey, publishMosque, S3ObjectStore, SupabaseCloudDb } from '../packages/cloud/src/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const envFile = `${root}apps/dashboard/.env.local`;
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  if (!existsSync(envFile)) {
    console.error('seed-media: apps/dashboard/.env.local is missing. Run corepack pnpm@9.15.0 dev:env first.');
    process.exit(1);
  }
  process.loadEnvFile(envFile);
}

// supabase-js is a dependency of packages/cloud, not of the repository root.
const require = createRequire(`${root}packages/cloud/package.json`);
const { createClient } = require('@supabase/supabase-js');

const MOSQUES = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'Masjid Al-Ikhlas' },
  { id: '22222222-2222-4222-8222-222222222222', name: 'Masjid Nurul Huda' },
];

function need(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`seed-media: ${name} is not set (see apps/dashboard/.env.example).`);
    process.exit(1);
  }
  return v;
}

const url = need('NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  console.error('seed-media: refusing to run against a non-local Supabase URL.');
  process.exit(1);
}
const sb = createClient(url, need('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
const buckets = { public: process.env.S3_PUBLIC_BUCKET || 'masjid-public', private: process.env.S3_PRIVATE_BUCKET || 'masjid-private' };
const store = new S3ObjectStore({
  endpoint: need('S3_ENDPOINT'),
  region: process.env.S3_REGION || 'local',
  accessKeyId: need('S3_ACCESS_KEY_ID'),
  secretAccessKey: need('S3_SECRET_ACCESS_KEY'),
  forcePathStyle: true,
  publicBaseUrl: process.env.S3_PUBLIC_BASE_URL || `${url}/storage/v1/object/public/${buckets.public}`,
});
const deps = { db: new SupabaseCloudDb(sb), store, now: () => new Date(), buckets };

const sample = JSON.parse(readFileSync(`${root}fixtures/sample-snapshot.json`, 'utf8'));
const photos = sample.content.photos.map((p, sort) => {
  const body = new Uint8Array(readFileSync(`${root}fixtures/media/${p.file}`));
  return {
    sort,
    body,
    row: {
      kind: 'image',
      sha256: createHash('sha256').update(body).digest('hex'),
      ext: 'jpg',
      bytes: body.byteLength,
      name: p.name,
      place_id: p.place.id,
      place_en: p.place.en === p.place.id ? '' : p.place.en,
      credit: p.credit,
      licence: p.licence,
      in_rotation: true,
      sort,
    },
  };
});

// Two short silent recordings for Al-Ikhlas, generated here so no binary lives in git: a valid
// MPEG-1 Layer III frame (128 kbps, 44.1 kHz, mono, no padding = 417 bytes, 26.12 ms) repeated.
const SILENT_FRAME = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(413)]);
const silentMp3 = (seconds) => new Uint8Array(Buffer.concat(Array.from({ length: Math.round(seconds / 0.026122) }, () => SILENT_FRAME)));
const RECORDINGS = [
  { seconds: 20, kind: 'sermon', title_id: 'Khutbah Jumat: menjaga lisan (contoh)', title_en: 'Friday sermon: guarding the tongue (sample)', speaker: 'Ust. Ahmad Fauzi, Lc.', date: '2026-11-27' },
  { seconds: 30, kind: 'class', title_id: 'Tafsir Juz \'Amma: pertemuan 1 (contoh)', title_en: 'Tafsir of Juz \'Amma: session 1 (sample)', speaker: 'Ust. Hanif Mubarok', date: '2026-11-23' },
].map((r) => {
  const body = silentMp3(r.seconds);
  return { ...r, body, sha256: createHash('sha256').update(body).digest('hex') };
});

let failed = false;
for (const m of MOSQUES) {
  for (const p of photos) {
    const file = `${p.row.sha256}.${p.row.ext}`;
    const key = mediaKey(m.id, file);
    const head = await store.head(buckets.private, key);
    if (!head || head.bytes !== p.row.bytes) await store.put(buckets.private, key, p.body, 'image/jpeg');

    const found = await sb.from('media').select('id').eq('mosque_id', m.id).eq('sha256', p.row.sha256).eq('ext', p.row.ext).maybeSingle();
    if (found.error) throw new Error(`seed-media: reading media failed (${found.error.code})`);
    const w = found.data
      ? await sb.from('media').update(p.row).eq('id', found.data.id)
      : await sb.from('media').insert({ ...p.row, mosque_id: m.id });
    if (w.error) throw new Error(`seed-media: writing media failed (${w.error.code})`);
  }
  if (m.id === MOSQUES[0].id) {
    for (const rec of RECORDINGS) {
      const file = `${rec.sha256}.mp3`;
      const key = mediaKey(m.id, file);
      const head = await store.head(buckets.private, key);
      if (!head || head.bytes !== rec.body.byteLength) await store.put(buckets.private, key, rec.body, 'audio/mpeg');
      const mediaRow = {
        kind: 'audio', sha256: rec.sha256, ext: 'mp3', bytes: rec.body.byteLength, name: rec.title_id, in_rotation: false, duration_s: rec.seconds,
      };
      const found = await sb.from('media').select('id').eq('mosque_id', m.id).eq('sha256', rec.sha256).eq('ext', 'mp3').maybeSingle();
      if (found.error) throw new Error(`seed-media: reading recordings failed (${found.error.code})`);
      const w = found.data
        ? await sb.from('media').update(mediaRow).eq('id', found.data.id).select('id').single()
        : await sb.from('media').insert({ ...mediaRow, mosque_id: m.id }).select('id').single();
      if (w.error) throw new Error(`seed-media: writing a recording failed (${w.error.code})`);
      const item = { mosque_id: m.id, media_id: w.data.id, kind: rec.kind, title_id: rec.title_id, title_en: rec.title_en, speaker: rec.speaker, date: rec.date };
      const have = await sb.from('audio_items').select('id').eq('media_id', w.data.id).maybeSingle();
      if (have.error) throw new Error(`seed-media: reading recordings failed (${have.error.code})`);
      const a = have.data ? await sb.from('audio_items').update(item).eq('id', have.data.id) : await sb.from('audio_items').insert(item);
      if (a.error) throw new Error(`seed-media: writing a recording failed (${a.error.code})`);
    }
  }
  const r = await publishMosque(deps, m.id, null);
  if (r.ok) {
    console.log(`seed-media: ${m.name}: ${photos.length} photos${m.id === MOSQUES[0].id ? `, ${RECORDINGS.length} recordings` : ''}, published version ${r.version}`);
  } else {
    failed = true;
    console.error(`seed-media: ${m.name}: publish failed: ${r.issues.map((i) => i.message.en).join(' ')}`);
  }
}
process.exit(failed ? 1 : 0);
