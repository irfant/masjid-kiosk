# Contributing to Masjid Kiosk

Thank you for helping. This project serves mosques that often have little money, unreliable internet and volunteer committees, so we value reliability and simplicity over features. You don't need to write code to help:

- **Test in a real mosque.** Run the hardware checklist in [`docs/hardware-test`](docs/hardware-test) and report what happened with the "Hardware / field report" issue form.
- **Translate.** Every interface text exists in Indonesian and English. Improvements to either, especially natural Indonesian for committees and worshippers, are welcome.
- **Report bugs** and **suggest features** through the issue forms.
- **Improve the documentation.**

[Bahasa Indonesia ↓](#bahasa-indonesia)

## Ground rules

These come from the [design](docs/specs/2026-11-22-masjid-kiosk-design.md) and are not up for trade-offs in a pull request:

1. **Prayer times must be right, or not shown.** Never show times from a clock the hub can't trust. A change that touches prayer times, the clock or iqamah needs tests against the Kemenag fixtures.
2. **Offline first.** The hub must work with no internet. Nothing on the TV or phone page may load from another host.
3. **No ads in the prayer hall.** Sponsor content stays off the hall TV by default.
4. **Privacy.** The hub doesn't log phone addresses, and the phone page doesn't track anyone.
5. **Small hardware.** The hub is a Raspberry Pi 4 with 1 GB. Watch memory, bundle size and CPU.
6. **Bilingual.** New interface text needs both Indonesian and English.

## Setting up

Follow [From a clean clone](README.md#from-a-clean-clone) in the README. In short, you need:

- Node 22 or later;
- pnpm 9.15.0 through Corepack (`corepack pnpm@9.15.0 …`);
- Docker (Colima on macOS) for the local Supabase stack.

The dev accounts are in [`supabase/README.md`](supabase/README.md). They exist only on your local stack.

## Making a change

1. **Open or find an issue first** for anything bigger than a small fix, so we can agree on the approach.
2. **Fork, then branch from `main`.**
3. **Write the test first** where you can. Every package has Vitest tests; the database has pgTAP tests in `supabase/tests`; the hub's shell scripts have bats tests.
4. **Run the checks** before you push:

   ```sh
   corepack pnpm@9.15.0 typecheck
   corepack pnpm@9.15.0 test
   npx --yes bats@1.11.0 devices/hub/test devices/hardware-test/test
   corepack pnpm@9.15.0 db:test        # if you touched supabase/
   corepack pnpm@9.15.0 e2e            # if you touched the dashboard or the hub agent
   ```

   The browser tests (`e2e`) need the local stack running, `dev:env` and `seed:media`, and Google Chrome installed for the video-encode test.

5. **Open a pull request** using the template. Keep it focused on one thing. Include screenshots for visible changes, at desktop width and at 360 px.

CI runs typecheck, unit tests, the shell tests and the database tests on every pull request.

## Style

- TypeScript strict and ES modules everywhere. Each package has its own `tsconfig.json`.
- Keep files small and focused. Match the style of the code around your change.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat(phone): …`, `fix(hub): …`, `docs: …`, `test(e2e): …`.
- Comments explain *why*, not *what*.
- Database changes are new migrations in `supabase/migrations`. Never edit one that has been released. Every table has row-level security and tests for it.

## Licence of contributions

By contributing, you agree that your code is licensed under the [AGPL-3.0](LICENSE) and your documentation under [CC BY-SA 4.0](docs/LICENSE.md), the project's licences. Only contribute material you have the right to share. Don't add photos, audio, fonts or Quran data unless their licence allows it, and credit them in [CREDITS.md](CREDITS.md).

---

## Bahasa Indonesia

Terima kasih sudah mau membantu. Proyek ini melayani masjid yang sering kali dananya terbatas, internetnya tidak stabil, dan pengurusnya relawan. Karena itu kami mengutamakan keandalan dan kesederhanaan dibanding banyaknya fitur.

**Cara membantu tanpa menulis kode:**

- **Uji di masjid sungguhan.** Jalankan daftar uji di [`docs/hardware-test`](docs/hardware-test), lalu laporkan hasilnya lewat formulir issue "Hardware / field report".
- **Terjemahan.** Semua teks antarmuka tersedia dalam bahasa Indonesia dan Inggris. Perbaikan bahasa Indonesia yang lebih alami untuk pengurus dan jamaah sangat kami harapkan.
- **Laporkan bug** atau **usulkan fitur** lewat formulir issue.
- **Perbaiki dokumentasi.**

**Aturan dasar:**

- Jadwal sholat harus benar, atau tidak ditampilkan sama sekali.
- Hub harus tetap berjalan tanpa internet.
- Tidak ada iklan di ruang sholat.
- Privasi jamaah dijaga.
- Perangkatnya kecil (RAM 1 GB), jadi hemat memori.
- Setiap teks antarmuka baru ditulis dalam dua bahasa.

**Langkah teknisnya** sama dengan bagian bahasa Inggris di atas: buat issue dulu, fork, buat branch dari `main`, tulis tes, jalankan pemeriksaan, lalu buka pull request. Diskusi di issue dan pull request boleh dalam bahasa Indonesia atau Inggris.
