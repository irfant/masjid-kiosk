import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, deleteAuthUser, deleteMailsTo, expectNoHorizontalScroll, mailsTo, savePreview, signIn as login } from './helpers';

const OWNER = 'pengurus@masjid.test';
const NEW = 'anggota-uji@masjid.test';
const url = `/m/${AL_IKHLAS}/anggota`;

async function signIn(page: Page, email: string) {
  await login(page, email);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}
const notice = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const alert = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text });
const member = (page: Page, email: string) => page.locator(`li[data-member-email="${email}"]`);

test.afterAll(async () => {
  await deleteAuthUser(NEW);
  await deleteMailsTo(NEW);
});

test('an owner invites a member, changes roles, and the last owner cannot be demoted', async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Anggota' })).toBeVisible();
  await expect(member(page, OWNER)).toContainText('Pengurus utama');
  await expect(member(page, OWNER)).toContainText('Anda');
  await expect(member(page, 'editor@masjid.test')).toContainText('Editor');
  await savePreview(page, 'dashboard-anggota');

  // the only owner cannot become an editor: the database refuses, in plain language
  await member(page, OWNER).getByLabel(`Peran ${OWNER}`).selectOption('editor');
  await member(page, OWNER).getByRole('button', { name: 'Simpan peran' }).click();
  await expect(alert(page, 'Masjid harus punya minimal satu pengurus utama.')).toBeVisible();
  await expect(member(page, OWNER).getByLabel(`Peran ${OWNER}`)).toHaveValue('owner');
  // nor be removed
  await member(page, OWNER).getByRole('button', { name: 'Keluarkan' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Ya, keluarkan' }).click();
  await expect(alert(page, 'Masjid harus punya minimal satu pengurus utama.')).toBeVisible();
  await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();

  // invite a new editor: the email goes out through Supabase Auth
  await page.getByLabel('Email', { exact: true }).fill(NEW);
  await page.getByLabel('Peran', { exact: true }).selectOption('editor');
  await page.getByRole('button', { name: 'Kirim undangan' }).click();
  await expect(notice(page, `${NEW} ditambahkan. Jika belum punya akun, undangan dikirim`)).toBeVisible();
  await expect(member(page, NEW)).toContainText('Editor');
  await expect.poll(async () => (await mailsTo(NEW)).length, { timeout: 15_000 }).toBeGreaterThan(0);

  // inviting again someone who never signed in sends a fresh link and says so (an expired
  // invitation is not a dead end); a member who already signed in gets "sudah menjadi anggota"
  const before = (await mailsTo(NEW)).length;
  await page.getByLabel('Email', { exact: true }).fill(NEW);
  await page.getByRole('button', { name: 'Kirim undangan' }).click();
  await expect(notice(page, `${NEW} sudah diundang tetapi belum pernah masuk. Tautan baru dikirim`)).toBeVisible();
  await expect.poll(async () => (await mailsTo(NEW)).length, { timeout: 15_000 }).toBeGreaterThan(before);
  await page.getByLabel('Email', { exact: true }).fill(OWNER); // signed in above
  await page.getByRole('button', { name: 'Kirim undangan' }).click();
  await expect(alert(page, 'sudah menjadi anggota')).toBeVisible();
  await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();

  // promote, then demote again (two owners now, so it is allowed), then remove
  await member(page, NEW).getByLabel(`Peran ${NEW}`).selectOption('owner');
  await member(page, NEW).getByRole('button', { name: 'Simpan peran' }).click();
  await expect(notice(page, 'Peran anggota diubah')).toBeVisible();
  await expect(member(page, NEW)).toContainText('Pengurus utama');
  await member(page, NEW).getByLabel(`Peran ${NEW}`).selectOption('editor');
  await member(page, NEW).getByRole('button', { name: 'Simpan peran' }).click();
  await expect(member(page, NEW).getByText('Editor', { exact: false }).first()).toBeVisible();

  await member(page, NEW).getByRole('button', { name: 'Keluarkan' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(`Keluarkan ${NEW}?`);
  await dialog.getByRole('button', { name: 'Ya, keluarkan' }).click();
  await expect(notice(page, 'Anggota dikeluarkan')).toBeVisible();
  await expect(member(page, NEW)).toHaveCount(0);
});

test('an editor does not see the member list', async ({ page }) => {
  await signIn(page, 'editor@masjid.test');
  await page.goto(url);
  await expect(page.getByText('Hanya pengurus utama yang dapat melihat dan mengelola anggota')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Daftar anggota' })).toHaveCount(0);
  await expect(page.getByText(OWNER)).toHaveCount(0);
});

test('the Anggota page fits a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, OWNER);
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: 'Anggota' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
