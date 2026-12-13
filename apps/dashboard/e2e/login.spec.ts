import { PRAYER_KEYS, type PrayerKey } from '@masjid/core';
import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, expectedTodayTimes, expectNoHorizontalScroll, savePreview, signIn } from './helpers';

const LABELS: Record<PrayerKey, RegExp> = {
  subuh: /Subuh/, terbit: /Terbit/, dzuhur: /Dzuhur|Jumat/, ashar: /Ashar/, maghrib: /Maghrib/, isya: /Isya/,
};

/** The overview's six times match core's computation from the stored settings. */
async function expectTodaysTimes(page: Page, email: string) {
  const times = page.getByRole('list', { name: 'Waktu sholat hari ini' });
  await expect(times.getByRole('listitem')).toHaveCount(6);
  const expected = await expectedTodayTimes(AL_IKHLAS, email);
  for (const k of PRAYER_KEYS) {
    await expect(times.getByRole('listitem').filter({ hasText: LABELS[k] })).toContainText(expected[k]);
  }
}

test('wrong password shows "Email atau kata sandi salah"', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Masuk ke dasbor masjid' })).toBeVisible();
  await savePreview(page, 'dashboard-login');
  await signIn(page, 'pengurus@masjid.test', 'bukan-kata-sandi-ini');
  await expect(page.locator('form').getByRole('alert')).toHaveText('Email atau kata sandi salah');
  await expect(page).toHaveURL(/\/login/);
});

test('an expired invitation or reset link points to "Lupa kata sandi?"', async ({ page }) => {
  await page.goto('/login?error=link');
  const alert = page.locator('form').getByRole('alert');
  await expect(alert).toContainText('sudah kedaluwarsa');
  await alert.getByRole('link', { name: 'Lupa kata sandi?' }).click();
  await expect(page).toHaveURL(/\/login\/lupa$/);
});

test("pengurus@masjid.test lands on Al-Ikhlas's overview with today's six prayer times", async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Masjid Al-Ikhlas' })).toBeVisible();

  await expectTodaysTimes(page, 'pengurus@masjid.test');
  await expect(page.getByText('Sholat berikutnya', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Menu utama' }).getByRole('link', { name: 'Jadwal Sholat' })).toBeVisible();
  await savePreview(page, 'dashboard-overview', '14:30');
});

test('the language toggle switches the labels to English', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  await page.getByRole('button', { name: 'English' }).click();

  const nav = page.getByRole('navigation', { name: 'Main menu' });
  await expect(nav.getByRole('link', { name: 'Overview' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Prayer times' })).toBeVisible();
  const times = page.getByRole('list', { name: "Today's prayer times" });
  await expect(times.getByRole('listitem').filter({ hasText: 'Fajr' })).toHaveCount(1);
  await expect(times.getByRole('listitem').filter({ hasText: 'Sunrise' })).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  // stays English after a reload (cookie), and switches back
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  await page.getByRole('button', { name: 'Bahasa Indonesia' }).click();
  await expect(page.getByRole('navigation', { name: 'Menu utama' }).getByRole('link', { name: 'Ringkasan' })).toBeVisible();
});

test('another mosque shows the Indonesian 403 page', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  const res = await page.goto('/m/22222222-2222-4222-8222-222222222222');
  expect(res?.status()).toBe(403);
  await expect(page.getByText('Anda tidak punya akses ke masjid ini.')).toBeVisible();
});

test('login and overview fit a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/login');
  await expectNoHorizontalScroll(page);
  await signIn(page, 'pengurus@masjid.test');
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  await expect(page.getByRole('list', { name: 'Waktu sholat hari ini' }).getByRole('listitem')).toHaveCount(6);
  await expectNoHorizontalScroll(page);
  // the menu opens from the top bar on phones
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('navigation', { name: 'Menu utama' }).getByRole('link', { name: 'Jadwal Sholat' })).toBeVisible();
});

test('a platform admin picks Al-Ikhlas from the home page and opens its overview', async ({ page }) => {
  await signIn(page, 'admin@masjid.test');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Pilih masjid' })).toBeVisible();
  await page.getByRole('link', { name: /Masjid Al-Ikhlas/ }).click();
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Masjid Al-Ikhlas' })).toBeVisible();
  await expectTodaysTimes(page, 'admin@masjid.test');
  const nav = page.getByRole('navigation', { name: 'Menu utama' });
  await expect(nav.getByRole('link', { name: 'Admin Platform' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Jadwal Sholat' })).toBeVisible();
  await expect(page.getByLabel('Pilih masjid')).toBeVisible();
});
