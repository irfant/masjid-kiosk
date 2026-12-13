## What and why

<!-- What does this change, and why? Link the issue: "Closes #…". -->

## How it was tested

<!-- Commands run and their result; for visible changes, screenshots at desktop width and 360 px. -->

- [ ] `corepack pnpm@9.15.0 typecheck`
- [ ] `corepack pnpm@9.15.0 test`
- [ ] `npx --yes bats@1.11.0 devices/hub/test devices/hardware-test/test` (if `devices/` changed)
- [ ] `corepack pnpm@9.15.0 db:test` (if `supabase/` changed)
- [ ] `corepack pnpm@9.15.0 e2e` (if the dashboard or hub agent changed)

## Ground rules

- [ ] Prayer times and the clock: unchanged, or covered by tests against the Kemenag fixtures
- [ ] Works offline; nothing on the TV or phone page loads from another host
- [ ] New interface text is in both Indonesian and English
- [ ] No new personal data is logged or stored
- [ ] Third-party material (photos, audio, fonts, Quran data) is licensed for this use and credited in `CREDITS.md`
