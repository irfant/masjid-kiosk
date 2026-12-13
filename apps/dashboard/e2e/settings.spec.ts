import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, expectNoHorizontalScroll, networkRowsAs, savePreview, serviceDb, signIn as login, waitForTvPreview } from './helpers';

/** Signs in and waits for the landing page, so the next goto carries the session. */
async function signIn(page: Page, email: string) {
  await login(page, email);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}

const JADWAL = `/m/${AL_IKHLAS}/jadwal`;
const toast = (page: Page) => page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' });

const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

async function setMaghribIqamah(page: Page, minutes: string) {
  const group = page.getByRole('group', { name: 'Iqamah Maghrib' });
  await group.getByLabel('Menit setelah adzan', { exact: true }).fill(minutes);
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
}

test('changing the Maghrib iqamah to 7 minutes saves, publishes, and the preview shows adhan + 7', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await page.goto(JADWAL);
  await expect(page.getByRole('heading', { level: 1, name: 'Jadwal Sholat' })).toBeVisible();
  try {
    const group = page.getByRole('group', { name: 'Iqamah Maghrib' });
    await group.getByLabel('Menit setelah adzan', { exact: true }).fill('7');
    // the preview follows the form before anything is saved
    const row = page.getByRole('table', { name: 'Pratinjau waktu sholat hari ini dan besok' }).locator('tr[data-prayer="maghrib"]');
    const cells = row.getByRole('cell');
    const adhan = (await cells.nth(0).innerText()).trim();
    await expect(cells.nth(1)).toHaveText(
      `${String(Math.floor((minutesOf(adhan) + 7) / 60)).padStart(2, '0')}:${String((minutesOf(adhan) + 7) % 60).padStart(2, '0')}`,
    );
    await page.getByLabel('Penyesuaian Subuh (menit)').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, 0));
    await savePreview(page, 'dashboard-jadwal');
    await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
    await expect(toast(page)).toContainText(/\(versi \d+\)/);

    // persisted: still 7 after a reload
    await page.reload();
    await expect(page.getByRole('group', { name: 'Iqamah Maghrib' }).getByLabel('Menit setelah adzan', { exact: true })).toHaveValue('7');
  } finally {
    await setMaghribIqamah(page, '5');
    await expect(toast(page)).toBeVisible();
  }
});

test('an invalid iqamah time is refused in Indonesian with a link to the field', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await page.goto(JADWAL);
  const group = page.getByRole('group', { name: 'Iqamah Isya' });
  await group.getByLabel('Cara menentukan').selectOption('fixed');
  // switching to a fixed time pre-fills the iqamah currently computed (not empty)
  await expect(group.getByLabel('Jam iqamah')).toHaveValue(/^\d\d:\d\d$/);
  // type=time cannot hold 25:00 in the browser, so force it past the control to prove the server refuses it
  await page.evaluate(() => {
    const input = document.getElementById('f-iqamah-isya') as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Belum tersimpan' });
  await expect(alert).toContainText('Belum tersimpan');
  await expect(alert).toContainText('Waktu iqamah Isya harus berformat JJ:MM');
  await alert.getByRole('link', { name: 'Ke isian' }).click();
  await expect(page.locator('#f-iqamah-isya')).toBeFocused();
});

test('an adjustment shows the Kemenag default and can be put back to default', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await page.goto(JADWAL);
  await expect(page.getByText('Bawaan Kemenag: +2 menit').first()).toBeVisible();
  const subuh = page.getByLabel('Penyesuaian Subuh (menit)');
  await expect(subuh).toHaveValue('');
  const reset = page.getByRole('button', { name: 'Kembalikan ke bawaan' });
  await expect(reset).toHaveCount(0);
  await subuh.fill('4');
  await expect(reset).toHaveCount(1);
  await reset.click();
  await expect(subuh).toHaveValue('');
  await expect(reset).toHaveCount(0);
});

test('an editor can save prayer settings but sees profile and theme read-only', async ({ page }) => {
  await signIn(page, 'editor@masjid.test');
  await page.goto(JADWAL);
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible();

  await page.goto(`/m/${AL_IKHLAS}/profil`);
  await expect(page.getByText('Hanya pengurus utama yang dapat mengubah profil masjid')).toBeVisible();
  await expect(page.getByLabel('Nama masjid')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Simpan dan kirim ke layar' })).toHaveCount(0);

  await page.goto(`/m/${AL_IKHLAS}/tampilan`);
  await expect(page.getByText('Hanya pengurus utama yang dapat mengganti tema')).toBeVisible();
  await expect(page.getByRole('button', { name: /Gunakan tema ini/ })).toHaveCount(0);
});

test('the owner edits the profile: coordinates outside Indonesia only warn, the timezone offers WIB, WITA and WIT', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await page.goto(`/m/${AL_IKHLAS}/profil`);
  await expect(page.getByLabel('Nama masjid')).toHaveValue('Masjid Al-Ikhlas');
  const tz = page.getByLabel('Zona waktu', { exact: true });
  await expect(tz.locator('option')).toHaveText(['WIB (Asia/Jakarta)', 'WITA (Asia/Makassar)', 'WIT (Asia/Jayapura)']);
  await expect(page.getByRole('button', { name: 'Gunakan lokasi perangkat ini' })).toBeVisible();

  const lat = page.getByLabel('Lintang (lat)');
  const lng = page.getByLabel('Bujur (lng)');
  const oldLat = await lat.inputValue();
  await lat.fill('51.5');
  await lng.fill('-0.12');
  await expect(page.getByText('Koordinat ini berada di luar wilayah Indonesia')).toBeVisible();
  await lat.fill(oldLat);
  await lng.fill('106.7991');
  await expect(page.getByText('Koordinat ini berada di luar wilayah Indonesia')).toHaveCount(0);

  await lat.fill('120');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Belum tersimpan' });
  await expect(alert).toContainText('Lintang harus berupa angka antara -90 dan 90');
  await alert.getByRole('link', { name: 'Ke isian' }).click();
  await expect(lat).toBeFocused();

  // a valid save publishes
  await lat.fill(oldLat);
  await page.getByLabel('Alamat atau daerah').fill('Kebayoran Baru, Jakarta Selatan');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(toast(page)).toBeVisible();
});

test('the owner switches the theme, which is highlighted and published', async ({ page }) => {
  const cspViolations: string[] = [];
  page.on('console', (m) => /Content Security Policy/i.test(m.text()) && cspViolations.push(m.text()));
  await signIn(page, 'pengurus@masjid.test');
  await page.goto(`/m/${AL_IKHLAS}/tampilan`);
  const cards = page.getByRole('list', { name: 'Tema' }).getByRole('listitem');
  await expect(cards).toHaveCount(3);
  const card = (id: string) => page.locator(`[data-theme-id="${id}"]`);
  await expect(card('langit-nusantara')).toHaveAttribute('data-selected', 'true');
  await expect(card('langit-nusantara')).toContainText('Tema aktif');
  // the TV preview: the hub's screen bundle, served by the dashboard with this mosque's content
  await expect(page.locator('[data-slot="tv-preview"]')).toBeVisible();
  await waitForTvPreview(page);
  await expect(page.frameLocator('[data-slot="tv-preview"] iframe').locator('body')).toContainText('Masjid Al-Ikhlas');
  // the preview's strict CSP blocks nothing it needs (bundle, fonts, API, signed photo URLs)
  expect(cspViolations).toEqual([]);
  const frameImages = await page.frameLocator('[data-slot="tv-preview"] iframe').locator('img[src]').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).naturalWidth));
  expect(frameImages.length).toBeGreaterThan(0);
  expect(frameImages.every((w) => w > 0)).toBe(true);
  await page.locator('[data-slot="tv-preview"]').scrollIntoViewIfNeeded();
  await savePreview(page, 'dashboard-tampilan');
  try {
    await card('ramadan').getByRole('button', { name: /Gunakan tema ini/ }).click();
    await expect(toast(page)).toBeVisible();
    await expect(card('ramadan')).toHaveAttribute('data-selected', 'true');
    await expect(card('langit-nusantara')).toHaveAttribute('data-selected', 'false');
  } finally {
    await card('langit-nusantara').getByRole('button', { name: /Gunakan tema ini/ }).click();
    await expect(card('langit-nusantara')).toHaveAttribute('data-selected', 'true');
  }
});

test('the settings pages fit a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, 'pengurus@masjid.test');
  for (const section of ['jadwal', 'profil', 'tampilan']) {
    await page.goto(`/m/${AL_IKHLAS}/${section}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});

// ------------------------------------------------------------------------------ mosque Wi-Fi
const WIFI_PASSWORD = 'wifi-rahasia-42';
const clearNetwork = async () => {
  await serviceDb().from('mosque_network').delete().eq('mosque_id', AL_IKHLAS);
};

test('the owner sets the mosque Wi-Fi; the password is never shown again, and clearing asks first', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await clearNetwork();
  try {
    await page.goto(`/m/${AL_IKHLAS}/profil`);
    const section = page.getByRole('region', { name: 'Wi-Fi masjid' });
    await expect(section).toBeVisible();
    // the default name is the placeholder until one is chosen
    await expect(section.getByLabel('Nama Wi-Fi')).toHaveAttribute('placeholder', /Al-Ikhlas/);
    await expect(section.getByLabel('Nama Wi-Fi')).toHaveValue('');
    await expect(section.getByText('Kata sandi tersimpan')).toHaveCount(0);

    // refused with a plain message next to the field: too long a name, too short a password
    await section.getByLabel('Nama Wi-Fi').fill('x'.repeat(33));
    await section.getByRole('button', { name: 'Simpan Wi-Fi' }).click();
    await expect(section.getByText('Nama Wi-Fi terlalu panjang')).toBeVisible();
    await section.getByLabel('Nama Wi-Fi').fill('Masjid Al-Ikhlas Info');
    await section.getByLabel('Kata sandi Wi-Fi (opsional)').fill('pendek');
    await section.getByRole('button', { name: 'Simpan Wi-Fi' }).click();
    await expect(section.getByText('Kata sandi harus 8 sampai 63')).toBeVisible();

    await section.getByLabel('Kata sandi Wi-Fi (opsional)').fill(WIFI_PASSWORD);
    await section.getByRole('button', { name: 'Simpan Wi-Fi' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Pengaturan Wi-Fi tersimpan' })).toBeVisible();
    await expect(section.getByText('Kata sandi tersimpan')).toBeVisible();
    await expect(section.getByLabel('Kata sandi baru (opsional)')).toHaveValue('');
    expect(await page.content()).not.toContain(WIFI_PASSWORD);

    // after a reload the name is back, the password is not
    await page.reload();
    await expect(page.getByLabel('Nama Wi-Fi')).toHaveValue('Masjid Al-Ikhlas Info');
    await expect(page.getByText('Kata sandi tersimpan')).toBeVisible();
    expect(await page.content()).not.toContain(WIFI_PASSWORD);
    await savePreview(page, 'dashboard-profil-wifi', undefined, { dir: 'plan-3-preview', fullPage: true });
    const stored = await serviceDb().from('mosque_network').select('network').eq('mosque_id', AL_IKHLAS).single();
    expect(stored.data?.network).toEqual({ ssid: 'Masjid Al-Ikhlas Info', password: WIFI_PASSWORD });

    // renaming keeps the password
    await page.getByLabel('Nama Wi-Fi').fill('Al-Ikhlas Info');
    await page.getByRole('button', { name: 'Simpan Wi-Fi' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Pengaturan Wi-Fi tersimpan' })).toBeVisible();
    expect((await serviceDb().from('mosque_network').select('network').eq('mosque_id', AL_IKHLAS).single()).data?.network).toEqual({ ssid: 'Al-Ikhlas Info', password: WIFI_PASSWORD });

    // removing the password asks first; Batal changes nothing
    await page.getByRole('button', { name: 'Hapus kata sandi' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Wi-Fi masjid menjadi terbuka');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Batal' }).click();
    await expect(page.getByText('Kata sandi tersimpan')).toBeVisible();
    await page.getByRole('button', { name: 'Hapus kata sandi' }).click();
    await page.getByRole('button', { name: 'Ya, hapus kata sandi' }).click();
    await expect(page.getByText('Kata sandi tersimpan')).toHaveCount(0);
    expect((await serviceDb().from('mosque_network').select('network').eq('mosque_id', AL_IKHLAS).single()).data?.network).toEqual({ ssid: 'Al-Ikhlas Info' });
  } finally {
    await clearNetwork();
  }
});

test('an editor does not see the Wi-Fi settings, and cannot read them from the database either', async ({ page }) => {
  await signIn(page, 'editor@masjid.test');
  await page.goto(`/m/${AL_IKHLAS}/profil`);
  await expect(page.getByRole('heading', { level: 1, name: 'Profil Masjid' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Wi-Fi masjid' })).toHaveCount(0);

  // and RLS hides the row from the editor even when one exists (the owner reads it)
  await serviceDb().from('mosque_network').upsert({ mosque_id: AL_IKHLAS, network: { ssid: 'Rahasia Info', password: WIFI_PASSWORD } });
  try {
    expect(await networkRowsAs(AL_IKHLAS, 'editor@masjid.test')).toEqual([]);
    expect(await networkRowsAs(AL_IKHLAS, 'pengurus@masjid.test')).toHaveLength(1);
  } finally {
    await clearNetwork();
  }
});

test('the Profil page with Wi-Fi fits a 360 px phone', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/m/${AL_IKHLAS}/profil`);
  await expect(page.getByRole('region', { name: 'Wi-Fi masjid' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await savePreview(page, 'dashboard-profil-wifi-360', undefined, { dir: 'plan-3-preview', fullPage: true });
});
