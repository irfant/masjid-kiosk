import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { AL_IKHLAS, deleteAuthUser, deleteMailsTo, latestAuthLink, mailsTo, serviceDb, signIn } from './helpers';

const INVITED = 'akun-undangan@masjid.test';
const FORGETFUL = 'akun-lupa@masjid.test';
const NEW_PASSWORD = 'bismillah layar masjid';

test.afterAll(async () => {
  for (const email of [INVITED, FORGETFUL]) {
    await deleteAuthUser(email);
    await deleteMailsTo(email);
  }
  await deleteMailsTo('tidak-terdaftar@masjid.test');
});

/** On /akun/sandi: a mismatch is refused next to the field, then the password is saved. */
async function setNewPassword(page: Page) {
  await expect(page).toHaveURL(/\/akun\/sandi$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Kata sandi' })).toBeVisible();
  await page.getByLabel('Kata sandi baru', { exact: true }).fill('pendek');
  await page.getByLabel('Ulangi kata sandi baru').fill('pendek');
  await page.getByRole('button', { name: 'Simpan kata sandi' }).click();
  await expect(page.getByText('Kata sandi paling sedikit 8 huruf.')).toBeVisible();
  await page.getByLabel('Kata sandi baru', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Ulangi kata sandi baru').fill(`${NEW_PASSWORD}!`);
  await page.getByRole('button', { name: 'Simpan kata sandi' }).click();
  await expect(page.getByText('Kedua kata sandi tidak sama.')).toBeVisible();
  await page.getByLabel('Ulangi kata sandi baru').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Simpan kata sandi' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Kata sandi tersimpan' })).toBeVisible();
}

async function signOutAndBackIn(page: Page, email: string) {
  await page.getByRole('button', { name: 'Keluar' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, email, NEW_PASSWORD);
  await expect(page).toHaveURL(new RegExp(`/m/${AL_IKHLAS}$`));
}

test('an invited member opens the email link, sets a password, and signs in with it later', async ({ page, browser }) => {
  // the platform admin invites from Al-Ikhlas's Anggota page
  await signIn(page, 'admin@masjid.test');
  await expect(page).toHaveURL(/localhost:3000\/$/);
  await page.goto(`/m/${AL_IKHLAS}/anggota`);
  await page.getByLabel('Email', { exact: true }).fill(INVITED);
  await page.getByRole('button', { name: 'Kirim undangan' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${INVITED} ditambahkan` })).toBeVisible();
  await expect.poll(async () => (await mailsTo(INVITED)).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const link = await latestAuthLink(INVITED);
  expect(link).toContain('type=invite');

  // the invitee, in their own browser
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000', locale: 'id-ID' });
  const invitee = await ctx.newPage();
  try {
    await invitee.goto(link);
    await setNewPassword(invitee);
    // the account area links here too
    await expect(invitee.getByRole('link', { name: 'Kata sandi' })).toHaveAttribute('href', '/akun/sandi');
    await signOutAndBackIn(invitee, INVITED);
  } finally {
    await ctx.close();
  }
});

// The reset action allows 5 requests per client address per 15 minutes (in memory). A dev server
// reused across runs would otherwise run out, so this test speaks from its own address: with the
// default TRUSTED_PROXY_HOPS=1 the rightmost X-Forwarded-For entry is the client, and `next dev`
// keeps a header the request already carries. No production code is involved.
test.describe('password reset', () => {
  test.use({ extraHTTPHeaders: { 'x-forwarded-for': `198.18.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}` } });

  test('"Lupa kata sandi?" answers the same for any email, and the emailed link sets a new password', async ({ page }) => {
    const db = serviceDb();
    const created = await db.auth.admin.createUser({ email: FORGETFUL, password: randomBytes(18).toString('base64url'), email_confirm: true });
    expect(created.error).toBeNull();
    await db.from('mosque_members').insert({ mosque_id: AL_IKHLAS, user_id: created.data.user!.id, role: 'editor' });

    await page.goto('/login');
    await page.getByRole('link', { name: 'Lupa kata sandi?' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Lupa kata sandi' })).toBeVisible();

    // an unknown address: the same neutral answer, and nothing is sent
    await page.getByLabel('Email').fill('tidak-terdaftar@masjid.test');
    await page.getByRole('button', { name: 'Kirim tautan' }).click();
    const sent = page.getByRole('status').filter({ hasText: 'Jika email itu terdaftar' });
    await expect(sent).toBeVisible();

    await page.reload();
    await page.getByLabel('Email').fill(FORGETFUL);
    await page.getByRole('button', { name: 'Kirim tautan' }).click();
    await expect(sent).toBeVisible();
    await expect.poll(async () => (await mailsTo(FORGETFUL)).length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(await mailsTo('tidak-terdaftar@masjid.test')).toEqual([]);

    const link = await latestAuthLink(FORGETFUL);
    expect(link).toContain('type=recovery');
    await page.goto(link);
    await setNewPassword(page);
    await signOutAndBackIn(page, FORGETFUL);
  });
});
