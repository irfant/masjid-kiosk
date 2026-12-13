import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, deleteContentWhere, expectNoHorizontalScroll, republishAllMosques, savePreview, serviceDb, signIn } from './helpers';
import { HUB, hubAgent, hubJson, portInUse, type HubHandle } from './hub';

// The phone page, end to end. First the dashboard's own preview (/preview/<id>/m/, members only).
// Then ruling P2-R1's real hub: it pairs with the code it shows, the committee adds a class and a
// recording, it publishes, the hub syncs, and http://localhost:8081/m/ lists the class under Kajian
// and plays the recording. The agent is restarted to trigger the sync (see full-flow.spec).

const OWNER = 'pengurus@masjid.test';
const OTHER_MOSQUE = '22222222-2222-4222-8222-222222222222';
const SOFTWARE = '0.9.0-e2e-phone';
const PREFIX = 'E2E Ponsel ';
const CLASS_TITLE = `${PREFIX}Tafsir Jumat`;
const REC_TITLE = `${PREFIX}Kajian Subuh`;
const fixture = (n: string) => fileURLToPath(new URL(`../../../fixtures/media/${n}`, import.meta.url));
const toast = (page: Page) => page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' });

let dataDir = '';
let hub: HubHandle | null = null;

async function clean() {
  await deleteContentWhere(AL_IKHLAS, OWNER, 'classes', 'title_id', PREFIX);
  await deleteContentWhere(AL_IKHLAS, OWNER, 'audio_items', 'title_id', PREFIX);
  await deleteContentWhere(AL_IKHLAS, OWNER, 'media', 'name', PREFIX);
}

test.beforeAll(async () => {
  if (await portInUse()) throw new Error('port 8081 is busy (a hub agent from an earlier run?): stop it first');
  dataDir = mkdtempSync(join(tmpdir(), 'masjid-hub-e2e-phone-'));
  await clean();
});

test.afterAll(async ({}, testInfo) => {
  await hub?.stop();
  await serviceDb().from('devices').update({ revoked_at: new Date().toISOString(), token_hash: null }).eq('software_version', SOFTWARE).is('revoked_at', null);
  await clean();
  try {
    await republishAllMosques(testInfo.project.use.baseURL);
  } catch (e) {
    console.warn('phone.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  }
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test('the dashboard previews the phone page for members only', async ({ page }) => {
  await signIn(page, OWNER);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`), { timeout: 40_000 });
  // the overview links to it, next to the TV preview
  const link = page.getByRole('link', { name: 'Lihat halaman ponsel' });
  await expect(link).toHaveAttribute('href', `/preview/${AL_IKHLAS}/m/`);

  await page.setViewportSize({ width: 360, height: 800 });
  const refused: string[] = [];
  // Only the phone page's own frame: the overview's TV-preview iframe polls /preview/<id>/api/pairing,
  // which has no route there (the TV reads 404 as "cloud off"), so counting iframes made this flaky.
  page.on('response', (r) => r.frame() === page.mainFrame() && r.status() >= 400 && r.url().includes('/preview/') && refused.push(`${r.status()} ${r.url()}`));
  await page.goto(`/preview/${AL_IKHLAS}/m/`);
  await expect(page.locator('header')).toContainText('Masjid Al-Ikhlas');
  await expect(page.locator('.tabs a')).toHaveText(['Beranda', "Al-Qur'an", 'Kajian']);
  await expectNoHorizontalScroll(page);
  // every request stayed under the preview prefix
  const bad = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((p) => !p.startsWith('/preview/')));
  expect(bad).toEqual([]);
  expect(refused).toEqual([]); // script, styles and fonts all came through
  // the Quran reader works from the build's data, 
  await page.locator('.tabs a', { hasText: "Al-Qur'an" }).click();
  await expect(page.getByRole('heading', { level: 2, name: "Al-Qur'an" })).toBeVisible();
  const surah = page.waitForResponse((r) => r.url().endsWith(`/preview/${AL_IKHLAS}/m/quran/surah/001.json`));
  await page.getByRole('link', { name: /Al-Faatiha/ }).click();
  expect((await surah).status()).toBe(200);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 2, name: "Al-Qur'an" })).toBeVisible();
  await page.locator('.tabs a', { hasText: 'Beranda' }).click();
  await expect(page.locator('main')).not.toBeEmpty();
  await savePreview(page, 'phone-preview', undefined, { dir: 'plan-3-preview' });

  // /m answers with the slash form
  const res = await page.request.get(`/preview/${AL_IKHLAS}/m`, { maxRedirects: 0 });
  expect(res.status()).toBe(301);
  expect(res.headers()['location']).toBe(`/preview/${AL_IKHLAS}/m/`);
  // a member of Al-Ikhlas only is refused another mosque's phone page and its assets
  expect((await page.request.get(`/preview/${OTHER_MOSQUE}/m/`)).status()).toBe(403);
  expect((await page.request.get(`/preview/${OTHER_MOSQUE}/api/quran-audio`)).status()).toBe(403);
});

test('a recording and a class added in the dashboard reach the hub phone page, which plays the recording', async ({ page, browser }) => {
  test.setTimeout(240_000);

  // the hub starts unpaired and shows a code; the owner claims it
  hub = hubAgent(dataDir, SOFTWARE);
  hub.start();
  await expect.poll(async () => (await hubJson<{ state: string }>('/api/pairing')).body?.state, { timeout: 30_000 }).toBe('pending');
  const { code } = (await hubJson<{ code: string }>('/api/pairing')).body as unknown as { code: string };
  await signIn(page, OWNER);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`), { timeout: 40_000 });
  await page.goto(`/m/${AL_IKHLAS}/layar`);
  await page.getByLabel('Kode di layar TV').fill(code);
  await page.getByLabel('Dipasang di layar').selectOption({ label: 'Aula utama' });
  await page.getByRole('button', { name: 'Pasang', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Perangkat terpasang' })).toBeVisible();
  await expect.poll(async () => (await hubJson<{ state: string }>('/api/pairing')).body?.state, { timeout: 30_000 }).toBe('paired');

  // add a class (Kajian) and a recording; each save publishes
  await page.goto(`/m/${AL_IKHLAS}/kajian`);
  await page.getByRole('button', { name: 'Tambah kajian' }).click();
  await page.getByLabel('Hari', { exact: true }).selectOption('5');
  await page.getByLabel('Waktu kajian (Indonesia)', { exact: true }).fill("Ba'da Maghrib");
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill(CLASS_TITLE);
  await page.getByLabel('Nama pengajar').fill('Ust. Ahmad');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible({ timeout: 40_000 }); // a save publishes; the first one also compiles its action in dev

  await page.goto(`/m/${AL_IKHLAS}/rekaman`);
  await page.getByRole('button', { name: 'Tambah rekaman' }).click();
  await page.getByLabel('Berkas audio (MP3 atau M4A)').setInputFiles(fixture('kajian-subuh.mp3'));
  await page.getByLabel('Jenis rekaman').selectOption('class');
  await page.getByLabel('Judul', { exact: true }).fill(REC_TITLE);
  await page.getByLabel('Pembicara (opsional)').fill('Ust. Ahmad');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible({ timeout: 40_000 }); // a save publishes; the first one also compiles its action in dev

  // trigger a sync: restart the agent (same data dir, saved credentials, immediate sync)
  await hub.stop();
  expect(await portInUse()).toBe(false);
  hub.start();
  await expect
    .poll(async () => JSON.stringify((await hubJson<{ content: unknown }>('/api/snapshot')).body?.content ?? null), { timeout: 45_000 })
    .toContain(REC_TITLE);

  // a phone on the hotspot: 360 px wide
  const phone = await browser.newPage({ viewport: { width: 360, height: 800 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
  try {
    const failures: string[] = [];
    phone.on('pageerror', (e) => failures.push(e.message));
    await phone.goto(`${HUB}/m/`);
    await expect(phone.locator('header')).toContainText('Masjid Al-Ikhlas');
    await phone.locator('.tabs a', { hasText: 'Kajian' }).click();
    await expect(phone.getByText(CLASS_TITLE)).toBeVisible();
    await expect(phone.getByText('Ust. Ahmad').first()).toBeVisible();
    await expectNoHorizontalScroll(phone);

    await phone.goto(`${HUB}/m/#/audio`);
    await phone.getByRole('button', { name: new RegExp(REC_TITLE) }).click();
    await expect
      .poll(() => phone.evaluate(() => (document.querySelector('audio') as HTMLAudioElement | null)?.currentTime ?? 0), { timeout: 20_000 })
      .toBeGreaterThan(0);
    // the audio came from the hub, with a range-capable answer
    const src = await phone.evaluate(() => (document.querySelector('audio') as HTMLAudioElement).currentSrc);
    expect(new URL(src).origin).toBe(HUB.replace('127.0.0.1', new URL(src).hostname));
    const partial = await phone.request.get(src, { headers: { range: 'bytes=0-99' } });
    expect(partial.status()).toBe(206);
    expect(failures).toEqual([]);
  } finally {
    await phone.close();
  }
});
