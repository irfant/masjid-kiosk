import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, dateInZone, deleteContentWhere, expectNoHorizontalScroll, fridayAfter, savePreview, signIn as login } from './helpers';

const EDITOR = 'editor@masjid.test';
const MARK = 'Uji e2e';

async function signIn(page: Page, email: string) {
  await login(page, email);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}

const url = (slug: string) => `/m/${AL_IKHLAS}/${slug}`;
const toast = (page: Page) => page.getByRole('status').filter({ hasText: 'Tersimpan dan dikirim ke layar' });
const row = (page: Page, text: string) => page.locator('li[data-row-id]').filter({ hasText: text });
const save = (page: Page) => page.getByRole('button', { name: 'Simpan dan kirim ke layar' }).click();

test.afterAll(async ({ browser }, testInfo) => {
  // The specs delete their rows behind the app's back: publish once so the live snapshot is clean.
  // Best effort: a failure here must not fail the run.
  const page = await browser.newPage({ baseURL: testInfo.project.use.baseURL });
  try {
    await signIn(page, EDITOR);
    await page.goto(url('jadwal'));
    await save(page);
    await expect(toast(page)).toBeVisible();
  } catch (e) {
    console.warn('content.spec: could not republish after cleanup:', e instanceof Error ? e.message : e);
  } finally {
    await page.close();
  }
});

test.afterEach(async () => {
  // whatever a test created is removed, even when it failed halfway
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'sermons', 'title_id', 'Keutamaan sedekah');
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'events', 'title_id', MARK);
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'announcements', 'text_id', MARK);
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'classes', 'title_id', MARK);
  await deleteContentWhere(AL_IKHLAS, EDITOR, 'quotes', 'text_id', MARK);
});

// Preview screenshots come from the clean seed data, before any test below creates a row.
test('preview screenshots of Khutbah Jumat and Pengumuman from the seed data', async ({ page }) => {
  test.skip(process.env.SAVE_PREVIEW !== '1', 'only when SAVE_PREVIEW=1');
  await signIn(page, EDITOR);
  await page.goto(url('khutbah'));
  await expect(row(page, 'Menjaga lisan')).toHaveCount(1);
  await savePreview(page, 'dashboard-khutbah');
  await page.goto(url('pengumuman'));
  await expect(row(page, 'Mohon nonaktifkan')).toHaveCount(1);
  await savePreview(page, 'dashboard-pengumuman');
  await page.setViewportSize({ width: 390, height: 844 });
  await savePreview(page, 'dashboard-pengumuman-mobile');
});

test('an editor adds a Friday sermon, edits it, then deletes it, and each step is published', async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(url('khutbah'));
  await expect(page.getByRole('heading', { level: 1, name: 'Khutbah Jumat' })).toBeVisible();
  const friday = fridayAfter(7);

  await page.getByRole('button', { name: 'Tambah khutbah' }).click();
  await page.getByLabel('Tanggal khutbah').fill(friday);
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill('Keutamaan sedekah');
  await page.getByLabel('Judul (English)', { exact: true }).fill('The virtue of charity');
  await page.getByLabel('Nama khatib').fill('Ust. Ahmad Fauzi, Lc.');
  await save(page);
  await expect(toast(page)).toContainText(/\(versi \d+\)/);

  const added = row(page, 'Keutamaan sedekah');
  await expect(added).toHaveCount(1);
  await expect(added).toContainText('Khatib: Ust. Ahmad Fauzi, Lc.');
  // a Friday later than the nearest sermon is not shown on the screens, and says why
  await expect(added.getByText('Tidak tampil di layar')).toBeVisible();

  // edit
  await added.getByRole('button', { name: 'Ubah' }).click();
  await expect(page.getByLabel('Judul (Indonesia)', { exact: true })).toHaveValue('Keutamaan sedekah');
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill('Keutamaan sedekah jariyah');
  await save(page);
  await expect(toast(page)).toContainText(/\(versi \d+\)/);
  await expect(row(page, 'Keutamaan sedekah jariyah')).toHaveCount(1);
  await page.reload();
  await expect(row(page, 'Keutamaan sedekah jariyah')).toHaveCount(1);

  // delete, after an in-page confirmation that says what disappears
  await row(page, 'Keutamaan sedekah jariyah').getByRole('button', { name: 'Hapus' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('akan hilang dari layar masjid');
  await confirm.getByRole('button', { name: 'Batal' }).click();
  await expect(row(page, 'Keutamaan sedekah jariyah')).toHaveCount(1);
  await row(page, 'Keutamaan sedekah jariyah').getByRole('button', { name: 'Hapus' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Ya, hapus' }).click();
  await expect(toast(page)).toContainText(/\(versi \d+\)/);
  await expect(row(page, 'Keutamaan sedekah')).toHaveCount(0);
});

test('an event title of only spaces is refused in Indonesian, next to the field, and nothing is saved', async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(url('agenda'));
  const before = await page.locator('li[data-row-id]').count();
  await page.getByRole('button', { name: 'Tambah agenda' }).click();
  await page.getByLabel('Waktu acara').fill(`${dateInZone(30)}T08:00`);
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill('     ');
  await save(page);

  const alert = page.getByRole('alert').filter({ hasText: 'Belum tersimpan' });
  await expect(alert).toContainText('Judul wajib diisi.');
  await expect(page.locator('#f-title_id-error')).toHaveText('Judul wajib diisi.');
  await expect(page.locator('#f-title_id')).toBeFocused();
  await alert.getByRole('link', { name: 'Ke isian' }).click();
  await expect(page.locator('#f-title_id')).toBeFocused();

  await page.getByRole('button', { name: 'Batal' }).click();
  await expect(page.locator('li[data-row-id]')).toHaveCount(before);
});

test('an event that is more than a day past is marked as not shown, with the reason', async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(url('agenda'));
  await page.getByRole('button', { name: 'Tambah agenda' }).click();
  await expect(page.getByText('Agenda yang sudah lewat lebih dari sehari tidak ditampilkan di layar.')).toBeVisible();
  await page.getByLabel('Waktu acara').fill(`${dateInZone(-10)}T08:00`);
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill(`${MARK} agenda lama`);
  await save(page);
  await expect(toast(page)).toBeVisible();
  const old = row(page, `${MARK} agenda lama`);
  await expect(old.getByText('Tidak tampil di layar')).toBeVisible();
  await expect(old).toContainText('sudah lewat lebih dari sehari');
  // the seeded upcoming events carry no such pill
  await expect(row(page, 'Santunan anak yatim').getByText('Tidak tampil di layar')).toHaveCount(0);
});

test('announcements: end before start is refused; a screen-specific one is saved; an ended one is marked', async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(url('pengumuman'));
  await expect(page.getByRole('heading', { level: 1, name: 'Pengumuman' })).toBeVisible();

  await page.getByRole('button', { name: 'Tambah pengumuman' }).click();
  await page.getByLabel('Teks pengumuman (Indonesia)', { exact: true }).fill(`${MARK} khusus muslimah`);
  await page.getByLabel('Semua layar').uncheck();
  await save(page);
  await expect(page.locator('#f-screens-error')).toContainText('Pilih minimal satu layar');
  await page.getByLabel('Ruang muslimah').check();
  await page.getByLabel('Mulai tampil (boleh kosong)').fill(`${dateInZone(2)}T10:00`);
  await page.getByLabel('Berhenti tampil (boleh kosong)').fill(`${dateInZone(2)}T09:00`);
  await save(page);
  await expect(page.locator('#f-ends-error')).toHaveText('Waktu selesai harus setelah waktu mulai.');
  await page.getByLabel('Berhenti tampil (boleh kosong)').fill(`${dateInZone(9)}T09:00`);
  await save(page);
  await expect(toast(page)).toContainText(/\(versi \d+\)/);
  const targeted = row(page, `${MARK} khusus muslimah`);
  await expect(targeted).toContainText('Layar: Ruang muslimah');
  await expect(targeted).toContainText('Mulai');
  // it has not started yet: scheduled (not "hidden"), with when it starts
  await expect(targeted.getByText('Terjadwal')).toBeVisible();
  await expect(targeted).toContainText(/Tampil mulai .*pukul 10:00 WIB/);
  await expect(targeted.getByText('Tidak tampil di layar')).toHaveCount(0);

  // an announcement that already ended
  await page.getByRole('button', { name: 'Tambah pengumuman' }).click();
  await page.getByLabel('Teks pengumuman (Indonesia)', { exact: true }).fill(`${MARK} sudah berakhir`);
  await page.getByLabel('Berhenti tampil (boleh kosong)').fill(`${dateInZone(-3)}T09:00`);
  await save(page);
  await expect(toast(page)).toBeVisible();
  const ended = row(page, `${MARK} sudah berakhir`);
  await expect(ended.getByText('Tidak tampil di layar')).toBeVisible();
  await expect(ended).toContainText('Waktu tampilnya sudah berakhir');
  await expect(ended).toContainText('Layar: Semua layar');
  // the seeded open-ended one is shown
  await expect(row(page, 'Mohon nonaktifkan nada dering').getByText('Tidak tampil di layar')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalScroll(page);
});

test('classes: a switched-off class says it is not on the screens', async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(url('kajian'));
  await page.getByRole('button', { name: 'Tambah kajian' }).click();
  await page.getByLabel('Hari', { exact: true }).selectOption('2');
  await page.getByLabel('Waktu kajian (Indonesia)', { exact: true }).fill("Ba'da Subuh");
  await page.getByLabel('Judul (Indonesia)', { exact: true }).fill(`${MARK} kajian`);
  await page.getByLabel('Tampilkan di layar').uncheck();
  await save(page);
  await expect(toast(page)).toBeVisible();
  const r = row(page, `${MARK} kajian`);
  await expect(r).toContainText("Setiap Selasa, Ba'da Subuh");
  await expect(r.getByText('Tidak tampil di layar')).toBeVisible();
});

test('quotes: Arabic is right-to-left in the Naskh font, and a platform quote can be hidden and shown again', async ({ page }) => {
  await signIn(page, EDITOR);
  await page.goto(url('kutipan'));

  await page.getByRole('button', { name: 'Tambah kutipan' }).click();
  const ar = page.getByLabel('Teks Arab (boleh kosong)');
  await expect(ar).toHaveAttribute('dir', 'rtl');
  await expect(ar).toHaveAttribute('lang', 'ar');
  // it uses the Arabic font token (the same family as an element styled with var(--font-naskh))
  const { field, token } = await ar.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.fontFamily = 'var(--font-naskh)';
    el.parentElement!.append(probe);
    const token = getComputedStyle(probe).fontFamily;
    probe.remove();
    return { field: getComputedStyle(el).fontFamily, token };
  });
  expect(field).toContain(token.split(',')[0]!);
  expect(token).not.toBe('');
  await ar.fill('إِنَّ مَعَ الْعُسْرِ يُسْرًا');
  await page.getByLabel('Terjemahan (Indonesia)', { exact: true }).fill(`${MARK} sesungguhnya bersama kesulitan ada kemudahan`);
  await page.getByLabel('Sumber (Indonesia)', { exact: true }).fill('QS. Al-Insyirah 94:6');
  await save(page);
  await expect(toast(page)).toBeVisible();
  const own = row(page, `${MARK} sesungguhnya`);
  await expect(own.locator('[dir="rtl"][lang="ar"]')).toHaveText('إِنَّ مَعَ الْعُسْرِ يُسْرًا');

  // platform quotes are listed read-only, with a hide toggle
  const platform = page.getByRole('list', { name: 'Daftar kutipan platform' });
  const quote = platform.getByRole('listitem').filter({ hasText: 'hati menjadi tenteram' });
  await expect(quote.getByRole('button', { name: 'Ubah' })).toHaveCount(0);
  await expect(quote.getByRole('button', { name: 'Hapus' })).toHaveCount(0);
  try {
    await quote.getByRole('button', { name: 'Sembunyikan di masjid ini' }).click();
    await expect(toast(page)).toBeVisible();
    await expect(quote).toHaveAttribute('data-hidden', 'true');
    await expect(quote.getByText('Tidak tampil di layar')).toBeVisible();
    await page.reload();
    await expect(quote).toHaveAttribute('data-hidden', 'true');
  } finally {
    await quote.getByRole('button', { name: 'Tampilkan lagi' }).click();
    await expect(quote).toHaveAttribute('data-hidden', 'false');
  }
});

test('another mosque\'s owner cannot see this mosque\'s content', async ({ page }) => {
  await login(page, 'lain@masjid.test');
  await page.waitForURL(/\/m\/[0-9a-f-]+$/);
  const r = await page.goto(url('khutbah'));
  expect(r?.status()).toBe(403);
});

test('the content pages and their forms fit a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, EDITOR);
  for (const [slug, add] of [['khutbah', 'Tambah khutbah'], ['kajian', 'Tambah kajian'], ['agenda', 'Tambah agenda'], ['pengumuman', 'Tambah pengumuman'], ['kutipan', 'Tambah kutipan']] as const) {
    await page.goto(url(slug));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: add }).click();
    await expect(page.getByRole('button', { name: 'Simpan dan kirim ke layar' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});
