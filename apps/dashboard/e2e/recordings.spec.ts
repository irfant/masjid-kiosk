import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, deleteContentWhere, expectNoHorizontalScroll, mediaRowsWithVariants, savePreview, signIn as login } from './helpers';

const EDITOR = 'editor@masjid.test';
const fixture = (n: string) => fileURLToPath(new URL(`../../../fixtures/media/${n}`, import.meta.url));
const REKAMAN = `/m/${AL_IKHLAS}/rekaman`;
const MEDIA = `/m/${AL_IKHLAS}/media`;
const PREFIX = 'E2E ';
const toast = (page: Page) => page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' });
const row = (page: Page, title: string) => page.locator('li[data-row-id]').filter({ hasText: title });

async function signIn(page: Page) {
  await login(page, EDITOR);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}

/** The snapshot as the preview route would publish it now (live from the database), read as the signed-in editor. */
async function snapshot(page: Page): Promise<{ content: { audio: { title: { id: string }; file: string; kind: string; speaker: string; durationS?: number }[]; photos: { kind: string; file: string; name: string; phone?: string }[] } }> {
  const res = await page.request.get(`/preview/${AL_IKHLAS}/api/snapshot`);
  expect(res.status()).toBe(200);
  return res.json();
}

async function clean() {
  // what these specs created: recordings (their media rows go with the last item) and videos by name; objects stay in storage
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'audio_items', 'title_id', PREFIX);
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'media', 'name', PREFIX);
}

test.beforeAll(clean);
test.afterEach(clean);

test.afterAll(async ({ browser }, testInfo) => {
  // rows were deleted behind the app's back: publish once so the live snapshot is clean
  const page = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  try {
    await signIn(page);
    await page.goto(`/m/${AL_IKHLAS}/jadwal`);
    await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
    await expect(toast(page)).toBeVisible();
  } catch (e) {
    console.warn('recordings.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  } finally {
    await page.close();
  }
});

test('an editor uploads a recording; it is listed, published in the snapshot, edited and deleted', async ({ page }) => {
  await signIn(page);
  await page.goto(REKAMAN);
  await expect(page.getByRole('heading', { level: 1, name: 'Rekaman' })).toBeVisible();

  await page.getByRole('button', { name: 'Tambah rekaman' }).click();
  // a wrong file type and a missing title are refused before anything is uploaded
  await page.getByLabel('Berkas audio (MP3 atau M4A)').setInputFiles(fixture('demak.jpg'));
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(page.getByText('Berkas harus berformat MP3 atau M4A.').first()).toBeVisible();
  await expect(page.getByText('Judul wajib diisi').first()).toBeVisible();
  expect(await mediaRowsWithVariants(AL_IKHLAS, EDITOR)).toEqual(expect.not.arrayContaining([expect.objectContaining({ kind: 'audio', name: expect.stringContaining(PREFIX) })]));

  await page.getByLabel('Berkas audio (MP3 atau M4A)').setInputFiles(fixture('kajian-subuh.mp3'));
  await page.getByLabel('Jenis rekaman').selectOption('class');
  await page.getByLabel('Judul', { exact: true }).fill(`${PREFIX}Kajian Subuh`);
  await page.getByLabel('Pembicara (opsional)').fill('Ust. Ahmad');
  await page.getByLabel('Tanggal (opsional)').fill('2026-12-04');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible();

  const item = row(page, `${PREFIX}Kajian Subuh`);
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Kajian');
  await expect(item).toContainText('Pembicara: Ust. Ahmad');
  await expect(item).toContainText(/Durasi \d+:\d\d/);

  const media = (await mediaRowsWithVariants(AL_IKHLAS, EDITOR)).find((m) => m.name === `${PREFIX}Kajian Subuh`);
  expect(media).toMatchObject({ kind: 'audio', ext: 'mp3', in_rotation: false, variant_of: null });
  expect(media!.duration_s).toBeGreaterThan(0);

  // the published snapshot lists it, with the file's hash and its length
  const heard = (await snapshot(page)).content.audio.find((a) => a.title.id === `${PREFIX}Kajian Subuh`);
  expect(heard).toMatchObject({ file: `${media!.sha256}.mp3`, kind: 'class', speaker: 'Ust. Ahmad' });
  expect(heard!.durationS).toBe(media!.duration_s);
  // and the TV's photo rotation does not
  expect((await snapshot(page)).content.photos.map((p) => p.file)).not.toContain(`${media!.sha256}.mp3`);

  // edit: the details change, the file does not
  await item.getByRole('button', { name: 'Ubah' }).click();
  await expect(page.getByLabel('Berkas audio (MP3 atau M4A)')).toHaveCount(0);
  await page.getByLabel('Judul', { exact: true }).fill(`${PREFIX}Kajian Subuh Pekan 2`);
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible();
  await expect(row(page, `${PREFIX}Kajian Subuh Pekan 2`)).toHaveCount(1);
  await expect.poll(async () => (await snapshot(page)).content.audio.map((a) => a.title.id)).toContain(`${PREFIX}Kajian Subuh Pekan 2`);

  // delete: asks first, then the item and its file row are gone and the snapshot follows
  await row(page, `${PREFIX}Kajian Subuh Pekan 2`).getByRole('button', { name: 'Hapus' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('tidak bisa dikembalikan');
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(row(page, `${PREFIX}Kajian Subuh`)).toHaveCount(0);
  await expect.poll(async () => (await snapshot(page)).content.audio.map((a) => a.title.id)).not.toContain(`${PREFIX}Kajian Subuh Pekan 2`);
  expect((await mediaRowsWithVariants(AL_IKHLAS, EDITOR)).some((m) => m.name === `${PREFIX}Kajian Subuh`)).toBe(false);
});

// A browser without WebCodecs video encoding (simulated: VideoEncoder removed before the page loads,
// so this does not depend on what the test browser can do): the person is told so and only the
// original is saved. The real encode is variant-encode.spec.ts, in the chrome-encode project.
test('a browser that cannot encode H.264 saves only the original and says so', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'VideoEncoder', { value: undefined, configurable: true });
  });
  await signIn(page);
  await page.goto(MEDIA);
  await page.getByLabel('Berkas foto atau video').setInputFiles(fixture('sample.mp4'));
  await page.getByLabel('Nama atau keterangan').fill(`${PREFIX}Video uji`);
  await page.getByLabel('Foto milik masjid sendiri').check();
  await page.getByRole('button', { name: 'Unggah', exact: true }).click();
  const job = page.getByRole('list', { name: 'Kemajuan unggahan' }).locator('li').first();
  await expect(job).toContainText(/Selesai|Gagal/, { timeout: 55_000 });
  await expect(job).not.toContainText('Gagal');
  await expect(job).toContainText('Video ini tidak tampil di ponsel karena peramban ini tidak bisa membuat versi ponsel. Unggah dari Chrome di komputer untuk menambahkannya.');

  const rows = await mediaRowsWithVariants(AL_IKHLAS, EDITOR);
  const original = rows.find((m) => m.name === `${PREFIX}Video uji` && m.variant_of === null)!;
  expect(original).toMatchObject({ kind: 'video', ext: 'mp4', in_rotation: true });
  expect(rows.some((m) => m.variant_of === original.id)).toBe(false);
  await expect(page.locator('li[data-media-id]').filter({ hasText: `${PREFIX}Video uji` })).toContainText('Tidak tampil di ponsel');
});

test('Rekaman fits a 360 px phone', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(REKAMAN);
  await expect(page.getByRole('heading', { level: 1, name: 'Rekaman' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Tambah rekaman' }).click();
  await expect(page.getByLabel('Berkas audio (MP3 atau M4A)')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

// Preview screenshot of the Rekaman page with a recording in it.
test('preview screenshot of Rekaman at 360 px', async ({ page }) => {
  test.skip(process.env.SAVE_PREVIEW !== '1', 'only when SAVE_PREVIEW=1');
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(REKAMAN);
  await page.getByRole('button', { name: 'Tambah rekaman' }).click();
  await page.getByLabel('Berkas audio (MP3 atau M4A)').setInputFiles(fixture('kajian-subuh.mp3'));
  await page.getByLabel('Jenis rekaman').selectOption('class');
  await page.getByLabel('Judul', { exact: true }).fill(`${PREFIX}Kajian Subuh`);
  await page.getByLabel('Pembicara (opsional)').fill('Ust. Ahmad');
  await page.getByLabel('Tanggal (opsional)').fill('2026-12-04');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible();
  await expect(row(page, `${PREFIX}Kajian Subuh`)).toHaveCount(1);
  await page.getByRole('button', { name: 'Tutup' }).click();
  await savePreview(page, 'dashboard-rekaman-360', undefined, { dir: 'plan-3-preview', fullPage: true });
});
