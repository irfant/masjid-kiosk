import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { hubAgent, hubJson, portInUse, HUB, type HubHandle } from './hub';
import { AL_IKHLAS, fridayAfter, republishAllMosques, savePreview, serviceDb, signIn, waitForTvPreview } from './helpers';

// The whole flow (ruling P2-R1): a real hub agent pairs with the code it shows, the committee
// claims it on the Layar page, edits the sermon, and the hub's TV shows the change.
//
// Triggering the sync: the agent clamps MASJID_SYNC_INTERVAL_S to at least 30 s (the brief's
// value 5 becomes 30), so after the edit the test restarts the agent with the same data
// directory. A starting agent loads its saved credentials and syncs at once. No production code
// is changed for the test.

const SOFTWARE = '0.9.0-e2e-full-flow';
const SERMON_ID = '11111111-0002-4000-8000-000000000001';
const NEW_TITLE = 'Menjaga amanah';

let dataDir = '';
let hub: HubHandle | null = null;
let original: { title_id: string; title_en: string; date: string } | null = null;

test.beforeAll(async () => {
  if (await portInUse()) throw new Error(`port 8081 is busy (a hub agent from an earlier run?): stop it first`);
  dataDir = mkdtempSync(join(tmpdir(), 'masjid-hub-e2e-'));
  const s = await serviceDb().from('sermons').select('title_id, title_en, date').eq('id', SERMON_ID).single();
  original = s.data as { title_id: string; title_en: string; date: string };
});

test.afterAll(async ({}, testInfo) => {
  // Leave the system as it was: hub stopped, its device revoked, the sermon restored, republished.
  await hub?.stop();
  const db = serviceDb();
  await db.from('devices').update({ revoked_at: new Date().toISOString(), token_hash: null }).eq('software_version', SOFTWARE).is('revoked_at', null);
  if (original) await db.from('sermons').update(original).eq('id', SERMON_ID);
  try {
    await republishAllMosques(testInfo.project.use.baseURL);
  } catch (e) {
    console.warn('full-flow.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  }
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test('a hub pairs with its code, the committee edits the sermon, and the hub TV shows it', async ({ page, browser }) => {
  test.setTimeout(180_000);

  // 1-2. the hub starts unpaired and shows a code
  hub = hubAgent(dataDir, SOFTWARE);
  hub.start();
  await expect.poll(async () => (await hubJson<{ state: string; code?: string }>('/api/pairing')).body?.state, { timeout: 30_000 }).toBe('pending');
  const { code } = (await hubJson<{ code: string }>('/api/pairing')).body!;
  expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

  // 3. the owner claims it on the Layar page
  await signIn(page, 'pengurus@masjid.test');
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  await page.goto(`/m/${AL_IKHLAS}/layar`);
  await page.getByLabel('Kode di layar TV').fill(code);
  await page.getByLabel('Dipasang di layar').selectOption({ label: 'Aula utama' });
  await page.getByRole('button', { name: 'Pasang', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Perangkat terpasang' })).toBeVisible();

  // the hub collects its token, syncs the current version and reports in (heartbeat at start)
  await expect.poll(async () => (await hubJson<{ state: string }>('/api/pairing')).body?.state, { timeout: 30_000 }).toBe('paired');
  await expect.poll(async () => (await hubJson('/api/snapshot')).status, { timeout: 30_000 }).toBe(200);
  const row = page.locator('tr[data-device-id]').filter({ hasText: SOFTWARE });
  await expect
    .poll(
      async () => {
        await page.reload();
        return (await row.textContent()) ?? '';
      },
      { timeout: 30_000 },
    )
    .toContain('Terhubung');
  await expect(row).toContainText('Aula utama');
  await expect(row.locator('[data-clock="trusted"]')).toHaveText('Jam tepat');
  await expect(row).toContainText('(terbaru)');
  await page.evaluate(() => window.scrollTo(0, 0));
  await savePreview(page, 'dashboard-layar', undefined, { fullPage: true });

  // 4. edit the sermon title on the Khutbah page
  await page.goto(`/m/${AL_IKHLAS}/khutbah`);
  const sermon = page.locator('li[data-row-id]').filter({ hasText: original!.title_id });
  await sermon.getByRole('button', { name: 'Ubah' }).click();
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill(NEW_TITLE);
  // this week's Friday (today when it is Friday), so the screens show this sermon whatever the run date
  await page.getByLabel('Tanggal khutbah').fill(fridayAfter(-1));
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' })).toBeVisible();

  // 5. trigger a sync: restart the agent (same data dir, saved credentials, immediate sync)
  await hub.stop();
  expect(await portInUse()).toBe(false);
  hub.start();

  // 6. the hub's snapshot and its TV page show the new title within 30 s
  await expect
    .poll(async () => (await hubJson<{ content: { sermon: { title: { id: string } } | null } }>('/api/snapshot')).body?.content.sermon?.title.id, {
      timeout: 30_000,
    })
    .toBe(NEW_TITLE);

  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await tv.goto(`${HUB}/tv?screen=main`);
    await expect(tv.locator('.t-sermon')).toContainText(NEW_TITLE);
    await tv.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].filter((i) => i.getAttribute('src')).map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r))))));
    });
    await savePreview(tv, 'hub-tv');
  } finally {
    await tv.close();
  }

  // the dashboard's own TV preview shows the same content
  await page.goto(`/m/${AL_IKHLAS}/tampilan`);
  await waitForTvPreview(page);
  await expect(page.frameLocator('[data-slot="tv-preview"] iframe').locator('.t-sermon')).toContainText(NEW_TITLE);

  // finally the device is revoked from the Layar page (cleanup also covers a failure above)
  await page.goto(`/m/${AL_IKHLAS}/layar`);
  await row.getByRole('button', { name: 'Cabut akses' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Ya, cabut akses' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Akses perangkat dicabut' })).toBeVisible();
  await expect(row).toHaveCount(0);
});
