import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { AL_IKHLAS, expectNoHorizontalScroll, republishAllMosques, serviceDb, signIn as login } from './helpers';

const OWNER = 'pengurus@masjid.test';
const SOFTWARE = '0.9.0-e2e-screens';
const url = `/m/${AL_IKHLAS}/layar`;

async function signIn(page: Page, email: string) {
  await login(page, email);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}

/** A hub asking to be paired, as the device API sees it (POST /api/device/pair/start). */
async function startPairing(request: APIRequestContext) {
  const res = await request.post('/api/device/pair/start', { data: { softwareVersion: SOFTWARE } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { code: string; deviceId: string; pairingSecret: string };
}

test.afterAll(async ({}, testInfo) => {
  // Whatever this spec paired or added is gone, even when a test failed halfway.
  const db = serviceDb();
  await db.from('devices').update({ revoked_at: new Date().toISOString(), token_hash: null }).eq('software_version', SOFTWARE).is('revoked_at', null);
  await db.from('screens').delete().eq('mosque_id', AL_IKHLAS).like('key', 'ruang-wanita%');
  try {
    await republishAllMosques(testInfo.project.use.baseURL);
  } catch (e) {
    console.warn('screens.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  }
});

test('an owner creates "Ruang Wanita", pairs a device with its code, sees it come online, then revokes it', async ({ page, request }) => {
  await signIn(page, OWNER);
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Layar' })).toBeVisible();

  // a screen; the key comes from the name
  await page.getByLabel('Nama layar', { exact: true }).fill('Ruang Wanita');
  await page.getByRole('button', { name: 'Tambah layar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' })).toBeVisible();
  const screens = page.getByRole('list', { name: 'Daftar layar' });
  await expect(screens.locator('li[data-screen-key="ruang-wanita"]')).toContainText('Ruang Wanita');
  await expect(screens.locator('li[data-screen-key="ruang-wanita"]')).toContainText('Kode layar: ruang-wanita');

  // a hub shows its code; the owner types it (lower case is fine) and chooses the new screen
  const hub = await startPairing(request);
  await page.getByLabel('Kode di layar TV').fill(hub.code.toLowerCase());
  await page.getByLabel('Dipasang di layar').selectOption({ label: 'Ruang Wanita' });
  await page.getByRole('button', { name: 'Pasang', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Perangkat terpasang' })).toBeVisible();

  const row = page.locator(`tr[data-device-id="${hub.deviceId}"]`);
  await expect(row).toContainText('Ruang Wanita');
  await expect(row).toContainText('Terputus');
  await expect(row).toContainText('Belum pernah melapor');
  await expect(row).toContainText('Belum ada laporan');

  // the hub collects its token and reports in with an unset clock
  const status = await request.post('/api/device/pair/status', { data: { deviceId: hub.deviceId, pairingSecret: hub.pairingSecret } });
  const { token } = (await status.json()) as { token: string };
  expect(token).toEqual(expect.any(String));
  const auth = { authorization: `Bearer ${token}` };
  const beat = await request.post('/api/device/heartbeat', {
    headers: auth,
    data: { health: { softwareVersion: SOFTWARE, clock: { state: 'untrusted', reason: 'rtc-invalid' }, phones: 3 } },
  });
  expect(beat.status()).toBe(200);
  expect((await request.post('/api/device/sync', { headers: auth, data: {} })).status()).toBe(200);

  await page.reload();
  await expect(row).toContainText('Terhubung');
  await expect(page.locator('[data-phones]')).toContainText('Ponsel terhubung: 3');
  await expect(row).toContainText(SOFTWARE);
  const clock = row.locator('[data-clock="untrusted"]');
  await expect(clock).toHaveText('Jam belum disetel');
  await expect(row).toContainText('layar menyembunyikan waktu sholat');

  // revoking asks first; Escape cancels and puts focus back on the button
  await row.getByRole('button', { name: 'Cabut akses' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Cabut akses' })).toBeFocused();

  // ... and says what happens to the TV
  await row.getByRole('button', { name: 'Cabut akses' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('tidak akan menerima pembaruan lagi');
  await expect(dialog).toContainText('tetap menampilkan konten terakhirnya');
  await expect(dialog.getByRole('button', { name: 'Batal' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Ya, cabut akses' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Akses perangkat dicabut' })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Perangkat terpasang' })).toBeFocused();

  // the device's token no longer works
  expect((await request.post('/api/device/sync', { headers: auth, data: {} })).status()).toBe(401);
});

test('an editor sees the screens and devices read-only', async ({ page }) => {
  await signIn(page, 'editor@masjid.test');
  await page.goto(url);
  await expect(page.getByText('Hanya pengurus utama yang dapat menambah layar')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Daftar layar' })).toContainText('Aula utama');
  await expect(page.getByRole('heading', { name: 'Pasang layar baru' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tambah layar' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Ganti nama/ })).toHaveCount(0);
});

test('the Layar page fits a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, OWNER);
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Layar' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
