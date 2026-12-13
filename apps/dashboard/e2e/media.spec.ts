import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, deleteContentWhere, expectNoHorizontalScroll, mediaRows, publishedPhotoFiles, savePreview, seedMedia, signIn as login } from './helpers';

const EDITOR = 'editor@masjid.test';
const fixture = (n: string) => fileURLToPath(new URL(`../../../fixtures/media/${n}`, import.meta.url));
const url = `/m/${AL_IKHLAS}/media`;
const toast = (page: Page) => page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' });
const card = (page: Page, name: string) => page.locator('li[data-media-id]').filter({ hasText: name });

async function signIn(page: Page) {
  await login(page, EDITOR);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}

async function upload(page: Page, file: string, f: { name: string; credit?: string; licence?: string; own?: boolean }) {
  await page.getByLabel('Berkas foto atau video').setInputFiles(fixture(file));
  await page.getByLabel('Nama atau keterangan').fill(f.name);
  if (f.own) await page.getByLabel('Foto milik masjid sendiri').check();
  else {
    await page.getByLabel('Nama fotografer atau pencipta').fill(f.credit ?? '');
    await page.getByLabel('Lisensi', { exact: true }).fill(f.licence ?? '');
  }
  await page.getByRole('button', { name: 'Unggah', exact: true }).click();
}

/** Whether the mosque had media before this spec (`seed:media`); restored afterwards if so. */
let hadSeedMedia = false;

test.beforeAll(async () => {
  // these specs start from an empty library: the seeded photos (if any) come back in afterAll
  hadSeedMedia = (await mediaRows(AL_IKHLAS, EDITOR)).length > 0;
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'media', 'name', '');
});

test.afterEach(async () => {
  // every media row now is one these specs created; objects stay in storage
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'media', 'name', '');
});

test.afterAll(async ({ browser }, testInfo) => {
  if (hadSeedMedia || process.env.SAVE_PREVIEW === '1') {
    // the fixture photos and their credits, re-uploaded where needed, and both mosques published
    seedMedia();
    return;
  }
  // rows were deleted behind the app's back: publish once so the live snapshot is clean
  const page = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  try {
    await signIn(page);
    await page.goto(`/m/${AL_IKHLAS}/jadwal`);
    await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
    await expect(toast(page)).toBeVisible();
  } catch (e) {
    console.warn('media.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  } finally {
    await page.close();
  }
});

test('an editor uploads a photo with credit, sees it in the grid, toggles it off and on; the snapshot follows', async ({ page }) => {
  await signIn(page);
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Media' })).toBeVisible();

  // credit and licence are required for a photo that is not the mosque's own
  await page.getByLabel('Berkas foto atau video').setInputFiles(fixture('demak.jpg'));
  await page.getByRole('button', { name: 'Unggah', exact: true }).click();
  await expect(page.getByText('Isi nama fotografer dan lisensinya').first()).toBeVisible();

  await upload(page, 'demak.jpg', { name: 'Masjid Agung Demak', credit: 'Budi Santoso', licence: 'CC BY-SA 4.0' });
  await expect(toast(page)).toBeVisible();
  const demak = card(page, 'Masjid Agung Demak');
  await expect(demak).toHaveCount(1);
  await expect(demak).toContainText('Budi Santoso');
  await expect(demak).toContainText('CC BY-SA 4.0');
  const img = demak.locator('img');
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0 && el.naturalWidth <= 1920)).toBe(true);

  const [row] = await mediaRows(AL_IKHLAS, EDITOR);
  expect(row).toMatchObject({ name: 'Masjid Agung Demak', ext: 'jpg', in_rotation: true });
  expect(await publishedPhotoFiles(AL_IKHLAS, EDITOR)).toContain(`${row!.sha256}.jpg`);

  // off: not in the next snapshot
  await demak.getByRole('checkbox', { name: 'Tampilkan di layar' }).focus();
  await page.keyboard.press('Space');
  await expect(toast(page)).toBeVisible();
  await expect(demak.getByRole('checkbox', { name: 'Tampilkan di layar' })).toBeFocused();
  await expect.poll(async () => (await publishedPhotoFiles(AL_IKHLAS, EDITOR)).includes(`${row!.sha256}.jpg`)).toBe(false);
  // on again
  await demak.getByRole('checkbox', { name: 'Tampilkan di layar' }).check();
  await expect.poll(async () => (await publishedPhotoFiles(AL_IKHLAS, EDITOR)).includes(`${row!.sha256}.jpg`)).toBe(true);

  // the same photo again is refused, nothing is duplicated
  await upload(page, 'demak.jpg', { name: 'Lagi', credit: 'Budi Santoso', licence: 'CC BY-SA 4.0' });
  await expect(page.getByRole('alert').filter({ hasText: 'sudah ada' })).toBeVisible();
  expect(await mediaRows(AL_IKHLAS, EDITOR)).toHaveLength(1);
});

test('photos reorder with the keyboard-friendly buttons and a photo is deleted after confirming', async ({ page }) => {
  await signIn(page);
  await page.goto(url);
  await upload(page, 'demak.jpg', { name: 'Satu', own: true });
  await expect(card(page, 'Satu')).toHaveCount(1);
  await upload(page, 'istiqlal.jpg', { name: 'Dua', own: true });
  await expect(card(page, 'Dua')).toHaveCount(1);
  const names = () => page.locator('li[data-media-id] [data-media-name]').allTextContents();
  expect(await names()).toEqual(['Satu', 'Dua']);

  await expect(page.getByRole('button', { name: 'Naikkan Satu' })).toBeDisabled();
  const up = (n: string) => page.getByRole('button', { name: `Naikkan ${n}` });
  const down = (n: string) => page.getByRole('button', { name: `Turunkan ${n}` });
  await up('Dua').focus();
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['Dua', 'Satu']);
  // Dua is now first: its up button is inert, focus moved to its down button and stays in the list
  await expect(down('Dua')).toBeFocused();
  await expect(up('Dua')).toBeDisabled();
  // and the same card can go straight back down with the keyboard (once the save has finished:
  // presses during a save are ignored, not queued)
  await expect(down('Dua')).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['Satu', 'Dua']);
  await expect(up('Dua')).toBeFocused();
  await expect(up('Dua')).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['Dua', 'Satu']);
  await expect(down('Dua')).toBeFocused();
  await expect.poll(async () => (await mediaRows(AL_IKHLAS, EDITOR)).map((r) => r.name)).toEqual(['Dua', 'Satu']);
  await page.reload();
  expect(await names()).toEqual(['Dua', 'Satu']);

  // dragging a card onto another also reorders
  await card(page, 'Satu').dragTo(card(page, 'Dua'));
  await expect.poll(names).toEqual(['Satu', 'Dua']);
  await expect.poll(async () => (await mediaRows(AL_IKHLAS, EDITOR)).map((r) => r.name)).toEqual(['Satu', 'Dua']);

  await card(page, 'Dua').getByRole('button', { name: 'Hapus' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Berkasnya tetap tersimpan');
  await dialog.getByRole('button', { name: 'Batal' }).click();
  await expect(card(page, 'Dua')).toHaveCount(1);
  await expect(card(page, 'Dua').getByRole('button', { name: 'Hapus' })).toBeFocused();
  await card(page, 'Dua').getByRole('button', { name: 'Hapus' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card(page, 'Dua').getByRole('button', { name: 'Hapus' })).toBeFocused();
  await card(page, 'Dua').getByRole('button', { name: 'Hapus' }).click();
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(card(page, 'Dua')).toHaveCount(0);
  await expect(card(page, 'Satu')).toHaveCount(1);
  // the card is gone: focus moves to the upload section's heading
  await expect(page.getByRole('heading', { name: 'Unggah foto atau video' })).toBeFocused();
});

test('another mosque\'s owner cannot open this mosque\'s media', async ({ page }) => {
  await login(page, 'lain@masjid.test');
  await page.waitForURL(/\/m\/[0-9a-f-]+$/);
  const res = await page.goto(url);
  expect(res?.status()).toBe(403);
  // and the upload API refuses them too
  const api = await page.request.post('/api/media/presign', {
    data: { mosqueId: AL_IKHLAS, sha256: 'c'.repeat(64), ext: 'jpg', bytes: 1000, kind: 'image', contentType: 'image/jpeg' },
  });
  expect(api.status()).toBe(403);
});

test('the media page fits a 360 px phone', async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Media' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

// Preview screenshot: clean seed plus the seeded fixture photos (scripts/seed-media.mjs).
test('preview screenshot of the Media page with the seeded photos', async ({ page }) => {
  test.skip(process.env.SAVE_PREVIEW !== '1', 'only when SAVE_PREVIEW=1');
  seedMedia();
  await signIn(page);
  await page.goto(url);
  await expect(page.locator('li[data-media-id]')).toHaveCount(5);
  await expect(card(page, 'Masjid Istiqlal')).toContainText('P. Hughes');
  for (const img of await page.locator('li[data-media-id] img').all()) {
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  }
  await savePreview(page, 'dashboard-media');
});
