import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, deleteContentWhere, mediaRowsWithVariants, signIn as login } from './helpers';

// Runs only in the chrome-encode project (installed Google Chrome): the real WebCodecs encode of a
// phone-sized variant. There is no fallback branch here: if this browser cannot encode H.264, the
// test fails, so a missing encoder is never mistaken for a pass.
const EDITOR = 'editor@masjid.test';
const PREFIX = 'E2E ';
const fixture = (n: string) => fileURLToPath(new URL(`../../../fixtures/media/${n}`, import.meta.url));
const card = (page: Page) => page.locator('li[data-media-id]').filter({ hasText: `${PREFIX}Video kodean` });

const clean = () => deleteContentWhere(AL_IKHLAS, EDITOR, 'media', 'name', PREFIX);
test.beforeAll(clean);
test.afterEach(clean);

test('an uploaded MP4 gets a real phone-sized variant that the snapshot lists, and deleting the original removes it', async ({ page }) => {
  test.setTimeout(180_000); // the encode wait below is 90 s; the 60 s project default is shorter than that
  await login(page, EDITOR);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  await page.goto(`/m/${AL_IKHLAS}/media`);

  const canEncode = await page.evaluate(async () => {
    if (typeof VideoEncoder === 'undefined') return false;
    const s = await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 854, height: 480, bitrate: 1_000_000 });
    return s.supported === true;
  });
  expect(canEncode, 'this browser must be able to encode H.264 (install Google Chrome)').toBe(true);

  await page.getByLabel('Berkas foto atau video').setInputFiles(fixture('sample.mp4'));
  await page.getByLabel('Nama atau keterangan').fill(`${PREFIX}Video kodean`);
  await page.getByLabel('Foto milik masjid sendiri').check();
  await page.getByRole('button', { name: 'Unggah', exact: true }).click();
  const job = page.getByRole('list', { name: 'Kemajuan unggahan' }).locator('li').first();
  await expect(job).toContainText(/Selesai|Gagal/, { timeout: 90_000 });
  await expect(job).toContainText('Selesai');
  await expect(job).not.toContainText('tidak tampil di ponsel');

  const rows = await mediaRowsWithVariants(AL_IKHLAS, EDITOR);
  const original = rows.find((m) => m.name === `${PREFIX}Video kodean` && m.variant_of === null)!;
  expect(original).toMatchObject({ kind: 'video', ext: 'mp4', in_rotation: true });
  const variant = rows.find((m) => m.variant_of === original.id);
  expect(variant, 'a variant row whose variant_of is the original').toBeDefined();
  expect(variant).toMatchObject({ kind: 'video', ext: 'mp4', in_rotation: false });

  // one card for the video, marked as shown on phones; the variant is not a card of its own
  await expect(card(page)).toHaveCount(1);
  await expect(card(page)).toContainText('Tampil di ponsel');

  // the published snapshot points the photo at its variant
  const res = await page.request.get(`/preview/${AL_IKHLAS}/api/snapshot`);
  expect(res.status()).toBe(200);
  const snap = (await res.json()) as { content: { photos: { file: string; phone?: string }[] } };
  const photo = snap.content.photos.find((p) => p.file === `${original.sha256}.mp4`);
  expect(photo?.phone).toBe(`${variant!.sha256}.mp4`);

  // deleting the original removes the variant row too
  await card(page).getByRole('button', { name: 'Hapus' }).click();
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(card(page)).toHaveCount(0);
  const after = await mediaRowsWithVariants(AL_IKHLAS, EDITOR);
  expect(after.filter((m) => m.id === original.id || m.id === variant!.id)).toEqual([]);
});
