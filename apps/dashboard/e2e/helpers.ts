import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeDay, localDateOf, PRAYER_KEYS, SnapshotSchema, type PrayerKey } from '@masjid/core';
import { expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

export const AL_IKHLAS = '11111111-1111-4111-8111-111111111111';

/** The dev accounts' password, read from supabase/seed.sql so it is written down in one place only. */
export function devPassword(): string {
  const seed = readFileSync(fileURLToPath(new URL('../../../supabase/seed.sql', import.meta.url)), 'utf8');
  const m = /dev_password\s+constant\s+text\s*:=\s*'([^']+)'/.exec(seed);
  if (!m) throw new Error('dev password not found in supabase/seed.sql');
  return m[1]!;
}

export async function signIn(page: Page, email: string, password = devPassword()) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Kata sandi').fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
}

/**
 * Saves a preview screenshot to docs/plan-2-preview/ (or `opts.dir`) when SAVE_PREVIEW=1. `browserTimeWib` (HH:MM)
 * sets the browser clock to that time today in Jakarta and reloads, so the next-prayer highlight
 * shows a daytime state whatever time the run happens (the server-rendered date is unchanged).
 */
export async function savePreview(page: Page, name: string, browserTimeWib?: string, opts: { fullPage?: boolean; dir?: string } = {}) {
  if (process.env.SAVE_PREVIEW !== '1') return;
  if (browserTimeWib) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    await page.clock.setFixedTime(new Date(`${today}T${browserTimeWib}:00+07:00`));
    await page.reload();
  }
  await page.evaluate(() => document.fonts.ready);
  const path = fileURLToPath(new URL(`../../../docs/${opts.dir ?? 'plan-2-preview'}/${name}.png`, import.meta.url));
  await page.screenshot({ path, fullPage: opts.fullPage ?? false });
}

export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Browser-safe settings from apps/dashboard/.env.local (written by `dev:env`). */
function publicEnv(): { url: string; anonKey: string } {
  const text = readFileSync(fileURLToPath(new URL('../.env.local', import.meta.url)), 'utf8');
  const get = (k: string) => new RegExp(`^${k}=(.*)$`, 'm').exec(text)?.[1]?.trim();
  const url = get('NEXT_PUBLIC_SUPABASE_URL');
  const anonKey = get('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  if (!url || !anonKey) throw new Error('apps/dashboard/.env.local is missing; run corepack pnpm@9.15.0 dev:env');
  return { url, anonKey };
}

/**
 * Today's adhan times (HH:MM, mosque time) computed with core from the mosque's settings as
 * stored in the database, read as `email` through RLS. Nothing is duplicated from the seed.
 */
export async function expectedTodayTimes(mosqueId: string, email: string): Promise<Record<PrayerKey, string>> {
  const { url, anonKey } = publicEnv();
  const sb = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authError } = await sb.auth.signInWithPassword({ email, password: devPassword() });
  if (authError) throw new Error(`sign-in for ${email} failed: ${authError.message}`);
  const [m, s] = await Promise.all([
    sb.from('mosques').select('id, name, place, lat, lng, timezone').eq('id', mosqueId).single(),
    sb.from('mosque_settings').select('prayer, iqamah, jumuah').eq('mosque_id', mosqueId).single(),
  ]);
  if (m.error || s.error) throw new Error('could not read the mosque or its settings');
  const shape = SnapshotSchema.shape;
  const input = {
    mosque: shape.mosque.parse(m.data),
    prayer: shape.prayer.parse(s.data.prayer),
    iqamah: shape.iqamah.parse(s.data.iqamah),
    jumuah: shape.jumuah.parse(s.data.jumuah),
  };
  const tz = input.mosque.timezone;
  const day = computeDay(input, localDateOf(new Date(), tz));
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return Object.fromEntries(PRAYER_KEYS.map((k) => [k, fmt.format(day.adhan[k])])) as Record<PrayerKey, string>;
}

/**
 * Deletes the rows of `table` in a mosque whose `column` starts with `prefix`, as `email` (through
 * RLS). Content specs use it to clean up whatever they created, even when a test failed halfway.
 */
export async function deleteContentWhere(mosqueId: string, email: string, table: string, column: string, prefix: string) {
  const { url, anonKey } = publicEnv();
  const sb = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authError } = await sb.auth.signInWithPassword({ email, password: devPassword() });
  if (authError) throw new Error(`sign-in for ${email} failed: ${authError.message}`);
  const { error } = await sb.from(table).delete().eq('mosque_id', mosqueId).like(column, `${prefix}%`);
  if (error) throw new Error(`cleanup of ${table} failed: ${error.message}`);
}

/** Today's date plus `n` days (YYYY-MM-DD) in the given zone. */
export function dateInZone(n: number, tz = 'Asia/Jakarta'): string {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The first Friday strictly after `afterDays` days from today. */
export function fridayAfter(afterDays: number, tz = 'Asia/Jakarta'): string {
  let n = afterDays;
  for (;;) {
    n += 1;
    const d = dateInZone(n, tz);
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 5) return d;
  }
}

/** The files (`<sha256>.<ext>`) in the mosque's latest published snapshot, read from storage with the local service key. */
export async function publishedPhotoFiles(mosqueId: string, email: string): Promise<string[]> {
  const { url, anonKey } = publicEnv();
  const text = readFileSync(fileURLToPath(new URL('../.env.local', import.meta.url)), 'utf8');
  const service = /^SUPABASE_SERVICE_ROLE_KEY=(.*)$/m.exec(text)?.[1]?.trim();
  if (!service) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing from apps/dashboard/.env.local');
  const sb = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authError } = await sb.auth.signInWithPassword({ email, password: devPassword() });
  if (authError) throw new Error(`sign-in for ${email} failed: ${authError.message}`);
  const v = await sb.from('content_versions').select('version').eq('mosque_id', mosqueId).single();
  if (v.error) throw new Error('could not read the published version');
  const res = await fetch(`${url}/storage/v1/object/masjid-private/snapshots/${mosqueId}/${v.data.version}.json`, {
    headers: { authorization: `Bearer ${service}`, apikey: service },
  });
  if (!res.ok) throw new Error(`snapshot ${v.data.version} not readable (${res.status})`);
  const snap = (await res.json()) as { content: { photos: { file: string }[] } };
  return snap.content.photos.map((p) => p.file);
}

/** The stored media rows of a mosque in grid order (name, sha256, ext, in_rotation), read as `email` (RLS). */
export async function mediaRows(mosqueId: string, email: string) {
  const { url, anonKey } = publicEnv();
  const sb = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authError } = await sb.auth.signInWithPassword({ email, password: devPassword() });
  if (authError) throw new Error(`sign-in for ${email} failed: ${authError.message}`);
  const r = await sb.from('media').select('name, sha256, ext, in_rotation, sort').eq('mosque_id', mosqueId).order('sort');
  if (r.error) throw new Error(`could not read media: ${r.error.message}`);
  return r.data as { name: string; sha256: string; ext: string; in_rotation: boolean; sort: number }[];
}

/** Every media row of a mosque with its kind and original (variant_of), read as `email` (RLS). */
export async function mediaRowsWithVariants(mosqueId: string, email: string) {
  const { url, anonKey } = publicEnv();
  const sb = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authError } = await sb.auth.signInWithPassword({ email, password: devPassword() });
  if (authError) throw new Error(`sign-in for ${email} failed: ${authError.message}`);
  const r = await sb.from('media').select('id, name, kind, sha256, ext, bytes, in_rotation, variant_of, duration_s').eq('mosque_id', mosqueId).order('created_at');
  if (r.error) throw new Error(`could not read media: ${r.error.message}`);
  return r.data as { id: string; name: string; kind: string; sha256: string; ext: string; bytes: number; in_rotation: boolean; variant_of: string | null; duration_s: number | null }[];
}

/** The `mosque_network` rows of a mosque that `email` can read through RLS (owners only: editors get none). */
export async function networkRowsAs(mosqueId: string, email: string) {
  const { url, anonKey } = publicEnv();
  const sb = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authError } = await sb.auth.signInWithPassword({ email, password: devPassword() });
  if (authError) throw new Error(`sign-in for ${email} failed: ${authError.message}`);
  const r = await sb.from('mosque_network').select('mosque_id, network').eq('mosque_id', mosqueId);
  if (r.error) throw new Error(`could not read mosque_network: ${r.error.message}`);
  return r.data as { mosque_id: string; network: unknown }[];
}

// ------------------------------------------------------------------ Task 9: service-side helpers

const ENV_LOCAL = () => readFileSync(fileURLToPath(new URL('../.env.local', import.meta.url)), 'utf8');
const envVar = (k: string) => new RegExp(`^${k}=(.*)$`, 'm').exec(ENV_LOCAL())?.[1]?.trim();

/** A service-role client for test setup and cleanup only (local stack; the key comes from .env.local). */
export function serviceDb() {
  const { url } = publicEnv();
  const key = envVar('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing from apps/dashboard/.env.local');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Publishes every mosque through the nightly endpoint (header x-cron-secret from .env.local). Best effort. */
export async function republishAllMosques(baseURL = 'http://localhost:3000'): Promise<void> {
  const secret = envVar('CRON_SECRET');
  if (!secret) throw new Error('CRON_SECRET missing from apps/dashboard/.env.local; run dev:env');
  const res = await fetch(`${baseURL}/api/cron/republish`, { method: 'POST', headers: { 'x-cron-secret': secret } });
  if (!res.ok) throw new Error(`republish failed (${res.status})`);
  const body = (await res.json()) as { ok: boolean; results: { name: string; ok: boolean }[] };
  if (!body.ok) console.warn('republish: some mosques failed:', body.results.filter((r) => !r.ok).map((r) => r.name).join(', '));
}

/** The latest published snapshot of a mosque, read from storage with the service key. */
export async function publishedSnapshot(mosqueId: string): Promise<{ version: number; content: Record<string, any> }> {
  const { url } = publicEnv();
  const key = envVar('SUPABASE_SERVICE_ROLE_KEY')!;
  const v = await serviceDb().from('content_versions').select('version').eq('mosque_id', mosqueId).single();
  if (v.error) throw new Error('could not read the published version');
  const res = await fetch(`${url}/storage/v1/object/masjid-private/snapshots/${mosqueId}/${v.data.version}.json`, {
    headers: { authorization: `Bearer ${key}`, apikey: key },
  });
  if (!res.ok) throw new Error(`snapshot ${v.data.version} not readable (${res.status})`);
  return (await res.json()) as { version: number; content: Record<string, any> };
}

/** Deletes an auth user by email (and so their memberships), if it exists. */
export async function deleteAuthUser(email: string): Promise<void> {
  const admin = serviceDb().auth.admin;
  const { data } = await admin.listUsers({ page: 1, perPage: 1000 });
  for (const u of data?.users ?? []) if (u.email === email) await admin.deleteUser(u.id);
}

const MAILPIT = 'http://127.0.0.1:54324';
export type Mail = { ID: string; Subject: string; To: { Address: string }[] };

/** Mailpit messages addressed to `email` (local stack's mail catcher). */
export async function mailsTo(email: string): Promise<Mail[]> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  if (!res.ok) throw new Error(`Mailpit search failed (${res.status})`);
  return ((await res.json()) as { messages: Mail[] }).messages;
}

export async function mailHtml(id: string): Promise<string> {
  return ((await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { HTML: string }).HTML;
}

export async function deleteMailsTo(email: string): Promise<void> {
  const ids = (await mailsTo(email)).map((m) => m.ID);
  if (ids.length) await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE', body: JSON.stringify({ IDs: ids }), headers: { 'content-type': 'application/json' } });
}

/** Re-runs scripts/seed-media.mjs: the five fixture photos for both seeded mosques, then publishes both. */
export function seedMedia(): void {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  execFileSync(process.execPath, [`${root}node_modules/tsx/dist/cli.mjs`, `${root}scripts/seed-media.mjs`], { cwd: root, stdio: 'pipe' });
}

/** Waits until the TV preview iframe has rendered the screen (and its fonts and first images). */
export async function waitForTvPreview(page: Page) {
  const frame = page.frameLocator('[data-slot="tv-preview"] iframe');
  await expect(frame.locator('.tv-grid')).toBeVisible({ timeout: 20_000 });
  await frame.locator('body').evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter((i) => i.getAttribute('src')).map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r))))));
  });
}

/** The dashboard link (/auth/callback?…) in the latest email to `email`, unescaped. */
export async function latestAuthLink(email: string): Promise<string> {
  const [mail] = await mailsTo(email);
  if (!mail) throw new Error(`no email to ${email}`);
  const m = /href="([^"]*\/auth\/callback\?[^"]*)"/.exec(await mailHtml(mail.ID));
  if (!m) throw new Error('no /auth/callback link in the email');
  return m[1]!.replaceAll('&amp;', '&');
}
