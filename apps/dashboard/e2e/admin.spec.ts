import { expect, test, type Page } from '@playwright/test';
import {
  AL_IKHLAS,
  deleteAuthUser,
  deleteMailsTo,
  expectNoHorizontalScroll,
  mailHtml,
  mailsTo,
  publishedSnapshot,
  republishAllMosques,
  savePreview,
  serviceDb,
  signIn as login,
} from './helpers';

const ADMIN = 'admin@masjid.test';
const OWNER_EMAIL = 'pengurus-uji@masjid.test';
const NEWS = 'Berita uji e2e';
const QUOTE = 'Kutipan uji e2e';

/** Signs in and waits for the landing page (admins: the mosque picker; owners: their mosque). */
async function signIn(page: Page, email: string) {
  await login(page, email);
  await expect(page).toHaveURL(email === ADMIN ? /localhost:3000\/$/ : new RegExp(`/m/${AL_IKHLAS}$`));
}

const notice = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text });

test.afterAll(async ({}, testInfo) => {
  const db = serviceDb();
  // the mosque first: its owner's account cannot go while they are its last owner
  await db.from('mosques').delete().like('name', 'Masjid Uji%');
  await deleteAuthUser(OWNER_EMAIL);
  await deleteMailsTo(OWNER_EMAIL);
  await db.from('news').delete().like('text_id', `${NEWS}%`);
  await db.from('quotes').delete().is('mosque_id', null).like('text_id', `${QUOTE}%`);
  try {
    await republishAllMosques(testInfo.project.use.baseURL);
  } catch (e) {
    console.warn('admin.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  }
});

test('the platform admin creates "Masjid Uji" with an owner invite, and the invite email arrives in Mailpit', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Admin Platform' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Bagian Admin Platform' }).getByRole('link', { name: /^Masjid/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Masjid' })).toBeVisible();
  const list = page.getByRole('list', { name: 'Daftar masjid' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await savePreview(page, 'dashboard-admin');

  // a mistake is explained next to its field
  await page.getByLabel('Nama masjid').fill('Masjid Uji');
  await page.getByRole('button', { name: 'Daftarkan dan kirim undangan' }).click();
  await expect(page.getByText('Tulis email pengurus utama yang benar.').first()).toBeVisible();

  await page.getByLabel('Alamat atau daerah').fill('Depok, Jawa Barat');
  await page.getByLabel('Lintang (lat)').fill('-6.4025');
  await page.getByLabel('Bujur (lng)').fill('106.7942');
  await expect(page.getByLabel('Zona waktu').locator('option')).toHaveText(['WIB (Asia/Jakarta)', 'WITA (Asia/Makassar)', 'WIT (Asia/Jayapura)']);
  await page.getByLabel('Zona waktu').selectOption('Asia/Jakarta');
  await page.getByLabel('Email pengurus utama').fill(OWNER_EMAIL);
  await page.getByRole('button', { name: 'Daftarkan dan kirim undangan' }).click();
  // creating, inviting and the first publish: allow for a cold dev server
  await expect(notice(page, `${OWNER_EMAIL} menjadi pengurus utamanya`)).toBeVisible({ timeout: 30_000 });
  await expect(list.locator('li').filter({ hasText: 'Masjid Uji' })).toContainText('Versi 1');

  // the invitation is in the local mail catcher, with a link back to the dashboard
  await expect.poll(async () => (await mailsTo(OWNER_EMAIL)).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const [mail] = await mailsTo(OWNER_EMAIL);
  expect(mail!.Subject).toBe('Undangan ke dasbor masjid');
  expect(await mailHtml(mail!.ID)).toMatch(/\/auth\/callback\?token_hash=[^"]+next=\/akun\/sandi/);

  // the new mosque has its owner (the invited account) and a main screen
  const db = serviceDb();
  const m = await db.from('mosques').select('id').eq('name', 'Masjid Uji').single();
  const members = await db.from('mosque_members').select('role').eq('mosque_id', m.data!.id);
  expect(members.data).toEqual([{ role: 'owner' }]);
  const screens = await db.from('screens').select('key').eq('mosque_id', m.data!.id);
  expect(screens.data).toEqual([{ key: 'main' }]);
});

test('platform news reaches every mosque on the next publish, and can be deleted', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/admin/berita');
  await page.getByRole('button', { name: 'Tambah berita' }).click();
  const text = `${NEWS}: pendaftaran manasik haji dibuka`;
  await page.getByLabel('Teks berita', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(notice(page, /Tersimpan dan dikirim ke \d+ masjid/)).toBeVisible();
  const item = page.getByRole('list', { name: 'Daftar berita' }).locator('li').filter({ hasText: text });
  await expect(item).toContainText('Selalu tampil');

  const tickerHas = async () => ((await publishedSnapshot(AL_IKHLAS)).content.news as { text: { id: string } }[]).some((n) => n.text.id === text);
  await expect.poll(tickerHas).toBe(true);

  await item.getByRole('button', { name: 'Hapus' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('hilang dari layar semua masjid');
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(notice(page, /Tersimpan dan dikirim ke \d+ masjid/)).toBeVisible();
  await expect(item).toHaveCount(0);
  await expect.poll(tickerHas).toBe(false);
});

test('platform quotes: add, edit and delete, each republished', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/admin/kutipan');
  await page.getByRole('button', { name: 'Tambah kutipan platform' }).click();
  await page.getByLabel('Terjemahan (Indonesia)', { exact: true }).fill(`${QUOTE}: sesungguhnya bersama kesulitan ada kemudahan`);
  await page.getByLabel('Sumber (Indonesia)', { exact: true }).fill('QS. Al-Insyirah 94:6');
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(notice(page, /Tersimpan dan dikirim ke \d+ masjid/)).toBeVisible();
  const item = page.getByRole('list', { name: 'Daftar kutipan platform' }).locator('li').filter({ hasText: QUOTE });
  await expect(item).toHaveCount(1);

  await item.getByRole('button', { name: 'Ubah' }).click();
  await page.getByLabel('Terjemahan (Indonesia)', { exact: true }).fill(`${QUOTE}: karena itu bersabarlah`);
  await page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();
  await expect(item).toContainText('karena itu bersabarlah');
  const quotes = async () => ((await publishedSnapshot(AL_IKHLAS)).content.quotes as { text: { id: string } }[]).map((q) => q.text.id);
  await expect.poll(quotes).toContain(`${QUOTE}: karena itu bersabarlah`);

  await item.getByRole('button', { name: 'Hapus' }).click();
  await page.getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(item).toHaveCount(0);
});

test('themes are listed read-only with their contrast check', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/admin/tema');
  const themes = page.getByRole('list', { name: 'Daftar tema' }).getByRole('listitem');
  await expect(themes).toHaveCount(3);
  for (const id of ['langit-nusantara', 'ramadan', 'teduh']) {
    await expect(page.locator(`li[data-theme-id="${id}"]`)).toContainText('Lolos uji kontras');
  }
  await expect(page.getByRole('button')).not.toContainText(['Gunakan tema ini']);
});

test('Admin Platform is hidden from everyone else, and fits a phone', async ({ page }) => {
  await signIn(page, 'pengurus@masjid.test');
  for (const path of ['/admin', '/admin/masjid', '/admin/berita']) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(404);
  }
  await page.context().clearCookies();
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, ADMIN);
  for (const path of ['/admin', '/admin/masjid', '/admin/kutipan', '/admin/berita', '/admin/tema']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});
