# Plan 1: Offline Hub Core and Hardware Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Raspberry Pi 4 1 GB hub that boots straight into the Langit Nusantara TV screen and shows correct prayer times, iqamah countdowns, quiet periods and mosque content from a local snapshot file, with no internet. Ends with the 7-day hardware test that decides whether the 1 GB hub and the Pi Zero 2 W player are good enough to buy in bulk.

**Architecture:** A pnpm TypeScript monorepo.
- `packages/core` holds the pure logic: snapshot and theme schemas, prayer times, status and quiet periods, clock trust, and the Hijri date. Both the hub agent and the TV page bundle it.
- `apps/hub-agent` is a Fastify server that loads the snapshot from disk, judges whether the clock can be trusted, and serves the TV page, the JSON API and media.
- `apps/screen` is the TV page in plain TypeScript and CSS (no SPA framework). It computes the countdown in the browser every second from the snapshot.
- `devices/hub` holds the install script and systemd units that run the agent and a WPE (Cog) kiosk on Raspberry Pi OS Lite.

**Tech Stack:** Node 22 LTS, TypeScript 5 (strict), pnpm workspaces, Vitest (+ happy-dom for the screen), zod 3, adhan 4.4, Fastify 5 with @fastify/static, esbuild, @fontsource fonts, cage + cog (WPE WebKit) on Raspberry Pi OS Lite 64-bit (Bookworm), autocannon for load tests.

**Spec:** `docs/specs/2026-11-22-masjid-kiosk-design.md`. The approved visual reference is `docs/design/langit-nusantara.html`. Executors read both.

**Plan sequence (each plan ships working software on its own):**
1. **This plan:** offline hub core and the hardware test (spec §12, steps 0–1).
2. Cloud and sync: Supabase schema with RLS, the dashboard for content and prayer settings, hub pairing, R2 publishing, `device-sync` and media sync (§12 step 2; spec §7.4, §7.6).
3. Phone page and hotspot: captive portal, network isolation, the phone layout, the Quran reader and audio (§12 step 3; §7.3, §9).
4. Screen players and fleet: player agent and pairing, software updates, the fleet view, setup mode, and the two SD images (§12 step 4; §7.5).
5. Support features and onboarding: donation QR, sponsor credits and rules, supporters, the application form, and volunteer installers (§12 step 6; §7.7, §7.9).

**Plan-level calls to flag to the product owner:**
- The spec (§7.1) says SQLite holds the snapshot. This plan stores it as one validated JSON file, swapped atomically, because the snapshot is always fetched and replaced as a whole. SQLite adds nothing until Plan 2 needs per-item queries, if it ever does.
- The spec says the hardware test uses a rough prototype page. This plan runs the test at the end, on the real TV page, which is a stronger test. Only the test units (one Pi 4 1 GB and one Pi Zero 2 W) are bought before that.

## Global Constraints

- **Runtime and language:** Node 22 LTS on the device and in CI. TypeScript `strict: true`. ES modules only.
- **Licence:** AGPL-3.0-only, with a `LICENSE` file at the repo root and `"license": "AGPL-3.0-only"` in every package.json.
- **Hub memory:** the hub agent stays under **150 MB RSS**. The hub has 1 GB in total, shared with the renderer and the OS.
- **No external requests from the TV page:** no Google Fonts and no CDN. Fonts are bundled from @fontsource.
- **Default calculation method is Kemenag:** Fajr 20°, Isha 18°, Shafi Asr, ihtiyat of +2 minutes on Fajr, Asr and Isha, +3 minutes on Dhuhr and Maghrib, −3 minutes on Terbit (sunrise, floored; M3: never later than Kemenag), seconds rounded up (ruling R11: calibrated against published Kemenag times).
- **Iqamah defaults:** Subuh 10, Dzuhur 10, Ashar 10, Maghrib 5, Isya 10 minutes after adhan.
- **Quiet-period defaults:**
  - daily prayers: from iqamah, for 8 minutes;
  - Jumu'ah: from the Jumu'ah time, for 40 minutes;
  - Tarawih: from Isya iqamah in Ramadan (Hijri month 9), for 75 minutes.
- **Clock trust (spec §7.2):** "unverified" after **30 days** without NTP. The last known good time is saved every **60 s**.
- **TV sizes (1920 × 1080):** prayer times at least **52 px**, countdown **100 px**, mosque name **62 px**.
- **Fixed copy, as `{ id, en }` pairs, rendered exactly:**
  - clock not trusted: "Jam belum disetel" / "Clock not set"
  - clock not verified: "Jam belum diverifikasi" / "Clock not verified"
  - quiet screen title: "Sholat berjamaah sedang berlangsung" / "Congregational prayer in progress"
  - quiet screen subtitle: "Mohon nonaktifkan ponsel Anda" / "Please silence your phone"
  - next-prayer label: "Sholat berikutnya" / "Next prayer"
  - iqamah label: "Menuju iqamah" / "Until iqamah"
- **Prayer keys** everywhere in code: `subuh | terbit | dzuhur | ashar | maghrib | isya`. Display names come from the snapshot's language table.
- **Times are always computed in the mosque's IANA timezone** (from the snapshot), never the device's system timezone.

## Review Focus

These are failure modes that no ordinary task test would catch. Each is pinned by a test in the task named.

1. **Device clock in UTC while the mosque is in WIB, WITA or WIT:** times must still show in mosque-local time. (Task 2, `uses mosque timezone not process timezone`)
2. **Midnight and after Isya:** the countdown must point at *tomorrow's* Subuh, using tomorrow's calculated time, and the date and Hijri date must change at midnight without a reload. (Task 3, `after isya targets tomorrow subuh`; Task 7, `date line updates across midnight`)
3. **Corrupt, half-written or missing snapshot file:** the agent keeps serving the last good snapshot. On a first boot with none at all, the TV shows a setup screen, never a blank page. (Task 6, `keeps last good snapshot when file is invalid`; Task 7, `renders setup screen without snapshot`)
4. **The clock jumps backwards or forwards mid-countdown** (an NTP correction): the countdown is recomputed every tick and never goes negative. (Task 3, `countdown never negative after clock jump`)
5. **Very long mosque names and Indonesian announcements:** text is clamped to its tile, never spilling off-screen or pushing the grid. (Task 7, `long text is clamped`)

---

## File Structure

```
package.json, pnpm-workspace.yaml, tsconfig.base.json, vitest.workspace.ts, LICENSE, .gitignore
packages/core/
  src/types.ts            PrayerKey, Lang, LocalText, DaySchedule, ScreenStatus, ClockAssessment
  src/snapshot.ts         zod schema `SnapshotSchema`, `parseSnapshot()`
  src/prayer.ts           `computeDay()`, `addDaysLocal()`
  src/status.ts           `screenStatus()`, `quietPeriodAt()`, `formatCountdown()`
  src/clock.ts            `assessClock()`
  src/hijri.ts            `hijriDate()`, `isRamadan()`
  src/theme.ts            zod `ThemeSchema`, `contrastRatio()`, `checkThemeContrast()`
  src/index.ts            re-exports
  test/*.test.ts
themes/langit-nusantara.json, themes/teduh.json, themes/ramadan.json
fixtures/sample-snapshot.json      mockup content (Masjid Al-Ikhlas, Jakarta)
fixtures/kemenag-jakarta.json      published Kemenag times for 3 dates
fixtures/media/                    5 credited photos (from photos/) + sample.mp3 + sample.mp4
apps/hub-agent/
  src/config.ts           paths and ports from env
  src/snapshot-store.ts   `SnapshotStore` (load, validate, watch, keep last good)
  src/clock-service.ts    `ClockService`, `LinuxClockProbe`, last-known-good persistence
  src/server.ts           `buildServer()` Fastify routes
  src/main.ts             wiring + graceful shutdown
  test/*.test.ts
apps/screen/
  src/main.ts             boot, polling, tick loop
  src/render.ts           `renderScreen()` builds the DOM from snapshot + status
  src/theme-apply.ts      `applyTheme()`, sky period → CSS variables
  src/pattern.ts          `patternSvg()` star8 / hex6
  src/arc.ts              `arcSvg()`, `sunPosition()`
  src/strings.ts          fixed copy table
  src/styles.css          layout from the approved mockup
  build.mjs               esbuild bundle → dist/ (with fonts)
  test/*.test.ts
devices/hub/
  install.sh              installs onto a fresh Raspberry Pi OS Lite
  systemd/masjid-agent.service, masjid-kiosk.service, masjid-renderer-restart.service/.timer
  config/zram.conf, config/watchdog.conf, config/rtc-ds3231.txt
devices/hardware-test/
  ap/hostapd.conf, ap/dnsmasq.conf, ap/setup-test-ap.sh   test-only hotspot, no captive portal
  player/setup-player.sh                                  Zero 2 W kiosk pointing at the hub
  loadtest.mjs, memlog.sh, analyse.mjs
docs/hardware-test/results.md
```

---

### Task 1: Monorepo, core types and snapshot schema

**Files:**
- Create: the root files above, `packages/core/{package.json,tsconfig.json,src/types.ts,src/snapshot.ts,src/index.ts}`, `fixtures/sample-snapshot.json`
- Test: `packages/core/test/snapshot.test.ts`

**Interfaces:**
- Produces:
  - `type PrayerKey = 'subuh'|'terbit'|'dzuhur'|'ashar'|'maghrib'|'isya'`
  - `type Lang = 'id'|'en'`
  - `type LocalText = { id: string; en: string }`
  - `parseSnapshot(json: unknown): Snapshot`, which throws a `ZodError`
  - `type Snapshot = z.infer<typeof SnapshotSchema>`

  The shape of `Snapshot`:
  - `version: number`
  - `mosque: { id, name, place, lat, lng, timezone (IANA), logo?: string }`
  - `languages: { primary: Lang, secondary?: Lang }`
  - `prayer: { method: 'kemenag', adjustments: Partial<Record<PrayerKey, number>>, overrides: { date: 'YYYY-MM-DD', times: Partial<Record<PrayerKey, 'HH:MM'>> }[], hijriOffset: -1|0|1 }`
  - `iqamah: Record<Exclude<PrayerKey,'terbit'>, { mode: 'after', minutes: number } | { mode: 'fixed', time: 'HH:MM' }>`
  - `jumuah: { time: 'HH:MM' }`
  - `quiet: { dailyMinutes, jumuahMinutes, tarawihMinutes, special: { date, time, minutes, label: LocalText }[] }`
  - `screens: { id, name: LocalText }[]`
  - `content`, holding:
    - `sermon?: { date, title: LocalText, khatib, imam }`
    - `classes: { day: 0..6, slot: LocalText, title: LocalText, teacher }[]`
    - `events: { start: ISO, title: LocalText, place: LocalText }[]`
    - `announcements: { text: LocalText, screens: string[] | 'all', from?: ISO, until?: ISO }[]`
    - `quotes: { kind: 'verse'|'hadith', ar, text: LocalText, ref: LocalText }[]`
    - `news: LocalText[]`
    - `photos: { file, name, place: LocalText, credit, licence }[]`
  - `theme: Theme` (`z.unknown()` in this task; Task 5 replaces it with `ThemeSchema`)

- [ ] **Step 1: Scaffold.** Run `git init`, add a pnpm workspace with `packages/*` and `apps/*`, a strict `tsconfig.base.json`, and `vitest.workspace.ts`. Copy the AGPL-3.0 text into `LICENSE`. Add a `.gitignore` covering `node_modules`, `dist` and `.superpowers`.
- [ ] **Step 2: Write the failing tests** in `snapshot.test.ts`:
  - `parses sample snapshot`: `parseSnapshot(fixture).mosque.timezone === 'Asia/Jakarta'`
  - `rejects unknown timezone`: a fixture with `timezone: 'Mars/Base'` throws
  - `rejects bad HH:MM`: `jumuah.time: '25:00'` throws
  - `defaults quiet minutes`: a fixture without `quiet` parses to `{dailyMinutes: 8, jumuahMinutes: 40, tarawihMinutes: 75, special: []}`
- [ ] **Step 3: Run.** `pnpm vitest run packages/core/test/snapshot.test.ts`. Expected: FAIL with "Cannot find module '../src/snapshot'".
- [ ] **Step 4: Implement** `SnapshotSchema` and `parseSnapshot` in `src/snapshot.ts`. Validate the timezone with `Intl.supportedValuesOf('timeZone').includes(tz)`. Write `fixtures/sample-snapshot.json` from the mockup's content (mosque, sermon, classes, events, announcements, two quotes, three news items, five photos with credits from the design doc's photo list, and screens `main` and `women`).
- [ ] **Step 5: Run.** Expected: 4 passed.
- [ ] **Step 6: Commit.** `git commit -m "chore: monorepo, core snapshot schema"`

### Task 2: Prayer times (Kemenag, adjustments, overrides, Jumu'ah, iqamah)

**Files:**
- Create: `packages/core/src/prayer.ts`, `fixtures/kemenag-jakarta.json`
- Test: `packages/core/test/prayer.test.ts`

**Interfaces:**
- Consumes: `Snapshot`, `PrayerKey`.
- Produces:
  - `type DaySchedule = { date: 'YYYY-MM-DD'; tz: string; adhan: Record<PrayerKey, Date>; iqamah: Record<Exclude<PrayerKey,'terbit'>, Date>; isFriday: boolean }`
  - `computeDay(s: Pick<Snapshot,'mosque'|'prayer'|'iqamah'|'jumuah'>, localDate: string): DaySchedule`
  - `localDateOf(instant: Date, tz: string): string`
  - `addDaysLocal(localDate: string, n: number): string`

- [ ] **Step 1: Collect the fixture.** From bimasislam.kemenag.go.id's prayer schedule for Kota Jakarta Pusat, copy the times for 2026-11-22, 2027-02-10 and 2027-06-21 into `fixtures/kemenag-jakarta.json` as `{ date, times: Record<PrayerKey,'HH:MM'> }[]`, with the source URL in a `source` field. Coordinates are lat −6.1754, lng 106.8272.
- [ ] **Step 2: Write the failing tests:**
  - `matches Kemenag Jakarta within 1 minute`: for each fixture date and prayer, `|computed − published| ≤ 1 min` (tightened by ruling R11, with never-earlier and four-city tests added)
  - `ihtiyat applied`: Fajr with default adjustments minus Fajr with `adjustments: {subuh: 0}` equals 2 minutes
  - `override wins`: an override `{date, times: {maghrib: '18:30'}}` makes `adhan.maghrib` show 18:30 in the mosque timezone
  - `iqamah after and fixed`: maghrib `{mode:'after',minutes:5}` gives adhan + 5 min; isya `{mode:'fixed',time:'20:00'}` gives 20:00 local
  - `friday jumuah replaces dzuhur iqamah`: on 2026-11-27 (a Friday), `isFriday === true` and `iqamah.dzuhur` is the `jumuah.time`
  - `uses mosque timezone not process timezone`: with `process.env.TZ = 'UTC'` set before import (run this test file with `TZ=UTC` in its vitest `env`), Jakarta's Subuh on 2026-11-22 still formats to the same local `HH:MM` as without it
  - `order is strictly increasing` across subuh, terbit, dzuhur, ashar, maghrib, isya
- [ ] **Step 3: Run.** `pnpm vitest run packages/core/test/prayer.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement `computeDay`.**
  - Use `CalculationMethod.Other()`, then set `fajrAngle = 20`, `ishaAngle = 18`, `madhab = Madhab.Shafi`, and `adjustments` = Kemenag ihtiyat `{fajr:2, sunrise:-3, dhuhr:3, asr:2, maghrib:3, isha:2}` with `Rounding.Up` (Terbit floored; −3 per M3) merged with `s.prayer.adjustments`.
  - adhan reads the *runtime-local* year, month and day of the Date it is given. So pass `new Date(y, m-1, d)` built from `localDate`, never an instant.
  - Turn `HH:MM` in the timezone into an instant with a small helper `zonedTimeToInstant(localDate, 'HH:MM', tz)` in the same file. Use `Intl.DateTimeFormat(...).formatToParts` to find the offset, with no extra dependency.
- [ ] **Step 5: Run.** Expected: 7 passed.
- [ ] **Step 6: Commit.** `git commit -m "feat(core): Kemenag prayer times with iqamah and jumuah"`

### Task 3: Screen status, quiet periods and countdown

**Files:**
- Create: `packages/core/src/status.ts`
- Test: `packages/core/test/status.test.ts`

**Interfaces:**
- Consumes: `computeDay`, `addDaysLocal`, `localDateOf`, `isRamadan` (Task 4). Write Task 4's `isRamadan` stub signature first if you are working out of order.
- Produces:
  - `type ScreenStatus = { mode: 'next'|'iqamah'|'quiet'; prayer: Exclude<PrayerKey,'terbit'>; target: Date; quiet?: { until: Date; kind: 'daily'|'jumuah'|'tarawih'|'special'; label?: LocalText } }`
  - `screenStatus(s: Snapshot, now: Date): ScreenStatus`
  - `quietPeriodAt(s: Snapshot, day: DaySchedule, now: Date): ScreenStatus['quiet'] | null`
  - `formatCountdown(ms: number): string`, which gives `H:MM:SS` when ≥ 1 h, otherwise `MM:SS`, and clamps below 0 to `00:00`

- [ ] **Step 1: Write the failing tests.** Use the sample snapshot and instants built with Task 2's helper:
  - `before subuh targets subuh`: at 03:00 local, mode is `next`, prayer is `subuh`
  - `between adhan and iqamah is iqamah`: at Maghrib + 2 min, mode is `iqamah` and target is Maghrib iqamah
  - `daily quiet for 8 minutes`: at Ashar iqamah + 3 min, mode is `quiet`, kind is `daily`, and until is iqamah + 8 min
  - `jumuah quiet 40 minutes`: on Friday 2026-11-27 at Jumu'ah time + 30 min, kind is `jumuah`
  - `tarawih quiet in ramadan only`: on 2027-02-15 (Ramadan 1448) at Isya iqamah + 60 min, kind is `tarawih`; on 2026-11-22 at the same offset, the result is not quiet
  - `special prayer`: a special entry `{date:'2027-03-10', time:'06:30', minutes:45}` gives kind `special` at 06:50
  - `after isya targets tomorrow subuh`: at 23:30 local, the target equals `computeDay(s, tomorrow).adhan.subuh` exactly
  - `countdown never negative after clock jump`: `formatCountdown(-5000) === '00:00'`, and `screenStatus` at target + 1 ms moves on to the next prayer
  - `formats`: `formatCountdown(3_723_000) === '1:02:03'`, `formatCountdown(59_000) === '00:59'`
- [ ] **Step 2: Run.** `pnpm vitest run packages/core/test/status.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Quiet takes priority over iqamah, and iqamah over next.
  - Terbit is never a target.
  - Always compute "today" with `localDateOf(now, tz)`.
- [ ] **Step 4: Run.** Expected: 9 passed.
- [ ] **Step 5: Commit.** `git commit -m "feat(core): screen status, quiet periods, countdown"`

### Task 4: Clock trust and Hijri date

**Files:**
- Create: `packages/core/src/clock.ts`, `packages/core/src/hijri.ts`
- Test: `packages/core/test/clock.test.ts`, `packages/core/test/hijri.test.ts`

**Interfaces:**
- Produces:
  - `type ClockInput = { now: Date; ntpSynced: boolean; lastNtpSync: Date | null; rtcPresent: boolean; rtcReadable: boolean; lastKnownGood: Date | null }`
  - `type ClockAssessment = { state: 'trusted'|'unverified'|'untrusted'; reason: 'ntp'|'rtc'|'rtc-missing'|'rtc-invalid'|'time-went-back'|'ntp-stale' }`
  - `assessClock(i: ClockInput): ClockAssessment`
  - `hijriDate(instant: Date, tz: string, offsetDays: -1|0|1, lang: Lang): { day: number; month: number; year: number; label: string }`
  - `isRamadan(localDate: string, tz: string, offsetDays: -1|0|1): boolean`

- [ ] **Step 1: Write the failing tests** for `assessClock`:
  - `ntp synced is trusted` (reason `ntp`)
  - `rtc missing without ntp is untrusted` (reason `rtc-missing`)
  - `rtc unreadable is untrusted` (reason `rtc-invalid`; this covers a dead battery or the oscillator-stop flag)
  - `time before last known good is untrusted` (`now` 10 min before `lastKnownGood`, reason `time-went-back`)
  - `rtc fine and recent ntp is trusted` (reason `rtc`, `lastNtpSync` 5 days ago)
  - `31 days since ntp is unverified` (reason `ntp-stale`)
  - `never synced but rtc fine is unverified`: `lastNtpSync` is null, so the "verified" timer counts from `lastKnownGood`'s first write. Treat null as stale.
- [ ] **Step 2: Write the failing tests** for `hijri`:
  - `2026-11-22 Jakarta matches Umm al-Qura`: pin the day, month and year to the published Umm al-Qura calendar for 2026-11-22. Expect 12 Jumada II 1448, but confirm against the official Umm al-Qura table before pinning.
  - `offset +1 shifts the day`
  - `isRamadan true on 2027-02-15 and false on 2026-11-22`
  - `label in id contains "1448"`
- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement.**
  - Hijri uses `Intl.DateTimeFormat('<lang>-u-ca-islamic-umalqura', { timeZone: tz })` with `formatToParts`, after shifting the instant by `offsetDays`.
  - `assessClock` is a pure decision table, applied in this order: ntp → rtc-missing → rtc-invalid → time-went-back → 30-day staleness.
- [ ] **Step 5: Run.** Expected: 11 passed.
- [ ] **Step 6: Commit.** `git commit -m "feat(core): clock trust and hijri date"`

### Task 5: Theme schema, contrast check and the three themes

**Files:**
- Create: `packages/core/src/theme.ts`, `themes/{langit-nusantara,teduh,ramadan}.json`
- Modify: `packages/core/src/snapshot.ts` (`theme: ThemeSchema`)
- Test: `packages/core/test/theme.test.ts`

**Interfaces:**
- Produces:
  - `ThemeSchema` (zod), with the exact shape in spec §8: `id, name, fonts{display,body,arabic}, sky{subuh,pagi,siang,ashar,maghrib,isya: {gradient:[3 colours], text, muted, tile, tileBorder}}, roles{next,verse,sermon,agenda,ticker}, pattern{kind:'star8'|'hex6', size, opacity}, shape{radius, heroRadius}, sun{day,night}`
  - `type Theme`
  - `type SkyPeriod = keyof Theme['sky']`
  - `skyPeriodAt(day: DaySchedule, now: Date): SkyPeriod`, with the boundaries from the mockup's `period()`: before subuh or after isya is `isya`; then `subuh`, `pagi` (from terbit), `siang` (from dzuhur), `ashar`, `maghrib`
  - `contrastRatio(fg: string, bg: string): number`, which accepts `#rrggbb` or `rgba()`. Composite rgba over the period's middle gradient colour before measuring.
  - `checkThemeContrast(t: Theme): { ok: boolean; failures: string[] }`
  - `BUNDLED_FONTS = ['Bricolage Grotesque','Plus Jakarta Sans','Marcellus','Figtree','Noto Naskh Arabic','Amiri']`

- [ ] **Step 1: Copy the three theme objects** from `langit-nusantara.html`'s `THEMES` array into the three JSON files, without the `note` field. Keep the font family names only: `"Bricolage Grotesque"`, not the CSS stack.
- [ ] **Step 2: Write the failing tests:**
  - `all shipped themes parse`
  - `rejects unbundled font`: a theme with `display: 'Comic Sans MS'` throws, because fonts must be in `BUNDLED_FONTS`
  - `contrast ratio of black on white is 21`
  - `shipped themes pass contrast`: for each period, `text` on the middle gradient colour is ≥ 4.5; for each role, `fg` on `bg` is ≥ 4.5; `next.fg` on `next.bg` is ≥ 3 (large numbers)
  - `detects failing theme`: setting `roles.verse.fg` to `#EEEEEE` on `#F4F3EF` gives `ok === false` with the failure naming `roles.verse`
  - `sky period boundaries`: at Ashar + 1 min the period is `ashar`, and at 23:00 it is `isya`
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** with WCAG 2.1 relative luminance. If a shipped theme fails, fix the theme value with the smallest change that passes and note it in the commit message. Do not loosen the thresholds.
- [ ] **Step 5: Run.** Expected: 6 passed, and the Task 1 snapshot tests still pass with the real theme in the fixture.
- [ ] **Step 6: Commit.** `git commit -m "feat(core): theme schema, contrast check, three themes"`

### Task 6: Hub agent: snapshot store, clock service and HTTP API

**Files:**
- Create: `apps/hub-agent/{package.json,tsconfig.json,src/config.ts,src/snapshot-store.ts,src/clock-service.ts,src/server.ts,src/main.ts}`
- Test: `apps/hub-agent/test/{snapshot-store,clock-service,server}.test.ts`

**Interfaces:**
- Consumes: `parseSnapshot`, `assessClock`, `ClockInput`.
- Produces:
  - `class SnapshotStore { constructor(dir: string); load(): Promise<void>; current(): Snapshot | null; version(): number | null; watch(onChange: () => void): () => void }`. It reads `<dir>/current.json` and serves media from `<dir>/media/`.
  - `interface ClockProbe { ntpStatus(): Promise<{ synced: boolean }>; rtc(): Promise<{ present: boolean; readable: boolean }> }`
  - `class LinuxClockProbe implements ClockProbe`. It uses `timedatectl show -p NTPSynchronized --value`, `/dev/rtc0` existence, and `hwclock --get` exit code 0.
  - `class ClockService { constructor(probe: ClockProbe, stateFile: string, now?: () => Date); start(): void; stop(): void; assessment(): ClockAssessment }`. It persists `{ lastKnownGood, lastNtpSync }` every 60 s and only advances `lastKnownGood` while trusted or unverified.
  - `buildServer(deps: { store: SnapshotStore; clock: ClockService; screenDir: string }): FastifyInstance`, with these routes:
    - `GET /tv` serves `screenDir/index.html`
    - `GET /assets/*` serves `screenDir/assets`
    - `GET /api/snapshot` returns 200 with JSON, or 204 when there is none
    - `GET /api/version` returns `{ version: number | null }`
    - `GET /api/time` returns `{ now: string (ISO), clock: ClockAssessment }`
    - `GET /api/quiet` returns `{ quiet: boolean }`, used by the nightly restart
    - `GET /media/:file` serves files with HTTP range support via @fastify/static
  - Config from env: `MASJID_DATA_DIR` (default `/var/lib/masjid`), `MASJID_SCREEN_DIR`, `PORT` (default 80).

- [ ] **Step 1: Write the failing tests.** Use temp directories, `fastify.inject`, and a fake `ClockProbe` and clock:
  - `loads valid snapshot`
  - `keeps last good snapshot when file is invalid`: load valid, overwrite with `{"broken":`, trigger reload, and `current().version` is unchanged
  - `null when no snapshot`: `GET /api/snapshot` returns 204
  - `serves media with range`: `Range: bytes=0-99` gives 206 and a 100-byte body
  - `api time reports untrusted when rtc missing and ntp off`
  - `persists last known good every minute`: with fake timers at +61 s, the state file's `lastKnownGood` equals the fake now
  - `time going back marks untrusted`: the state file has `lastKnownGood` at 10:00, and the fake now is 09:50, giving `untrusted`
  - `api quiet true during daily quiet period`: inject a clock at Ashar iqamah + 2 min
- [ ] **Step 2: Run.** `pnpm vitest run apps/hub-agent`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Write the state file atomically: write to `*.tmp`, then rename.
  - `watch` uses `fs.watch` on the directory with a 500 ms debounce.
  - `main.ts` wires everything up, logs memory every 10 min (`process.memoryUsage().rss`), and shuts down on SIGTERM.
- [ ] **Step 4: Run.** Expected: 8 passed.
- [ ] **Step 5: Commit.** `git commit -m "feat(hub-agent): snapshot store, clock service, API"`

### Task 7: TV screen page (Langit Nusantara)

**Files:**
- Create: `apps/screen/{package.json,build.mjs,src/main.ts,src/render.ts,src/theme-apply.ts,src/pattern.ts,src/arc.ts,src/strings.ts,src/styles.css,index.html}`
- Test: `apps/screen/test/{render,theme-apply,bundle}.test.ts`

**Interfaces:**
- Consumes:
  - `screenStatus`, `computeDay`, `formatCountdown`, `hijriDate`, `skyPeriodAt` and `Theme` from core;
  - the API from Task 6. The page reads the screen id from `?screen=` and defaults to `main`.
- Produces:
  - `renderScreen(root: HTMLElement, input: { snapshot: Snapshot | null; screenId: string; lang: Lang; now: Date; clock: ClockAssessment }): void`, which builds the whole DOM. It is idempotent: it re-renders only when the snapshot version, language or screen id changes.
  - `tick(root: HTMLElement, input): void`, which updates the clock, countdown, labels, `is-next`/`is-past` classes, the sun position, the sky period, the quiet overlay and the clock banner.
  - `applyTheme(el: HTMLElement, theme: Theme, period: SkyPeriod): void`
  - `patternSvg(kind, size, opacity, strokeWidth): string`
  - `arcSvg(day: DaySchedule): string`
  - `sunPosition(day, now): { x: number; y: number; night: boolean }`

  All of these are ported from the mockup's `tv()`, `applyTheme()`, `patternSVG()` and `arcSVG()`, with the CSS taken from its kiosk-layout section.

- [ ] **Step 1: Write the failing tests** (happy-dom):
  - `renders grid tiles from sample snapshot`: `.t-hero, .t-photo, .t-verse, .t-times, .t-ann, .t-sermon, .t-agenda` all exist, and `.m-name` text is `Masjid Al-Ikhlas`
  - `marks next prayer`: at 15:00 Jakarta on 2026-11-22, `[data-p="ashar"]` has `is-next`
  - `quiet overlay shown during quiet`: at Ashar iqamah + 2 min, `.ov` is not hidden and its title is the fixed copy for `lang`
  - `clock not set replaces times`: with clock `untrusted`, `.t-times` and `.t-hero .cd` are hidden, and a `.clock-banner` shows "Jam belum disetel" / "Clock not set"
  - `clock unverified shows badge but keeps times`: `.clock-badge` text is "Jam belum diverifikasi", and times are visible
  - `renders setup screen without snapshot`: `snapshot: null` gives a `.setup` element with the mosque-less setup message, and no `.tv-grid`
  - `empty tiles fold`: a snapshot with no sermon and no events removes `.t-sermon` and `.t-agenda`, and `.t-verse` spans rows 4–6
  - `screen targeting`: an announcement with `screens: ['women']` is absent for `screenId: 'main'` and present for `women`
  - `long text is clamped`: a 300-character mosque name and announcement get the `clamp-1` and `clamp-2` classes, whose CSS uses `-webkit-line-clamp`
  - `date line updates across midnight`: tick at 23:59:59, then at 00:00:01 the next day, changes the `[data-t="date"]` and `[data-t="hijri"]` text
  - `applyTheme sets sky and role variables`: `--next-bg` equals the theme value, and `--sky` contains the period's first gradient colour
- [ ] **Step 2: Write the failing bundle test.** `bundle.test.ts` runs `node build.mjs` and asserts:
  - `dist/index.html` and `dist/assets/*.woff2` exist (all six bundled families);
  - no file in `dist/` contains `fonts.googleapis.com`, `gstatic` or `http://` / `https://` URLs, except inside licence comments.
- [ ] **Step 3: Run.** `pnpm vitest run apps/screen`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - Port the layout and CSS from the mockup. Keep its sizes: 62 px mosque name, 104 px next-prayer name, 100 px countdown, 52 px prayer times.
  - **Fonts:** @fontsource packages, copied into `dist/assets` by `build.mjs`.
  - **Polling:** `main.ts` polls `/api/version` every 30 s and reloads `/api/snapshot` when it changes; polls `/api/time` every 60 s to correct for drift between the page clock and the hub clock; and ticks every 1 s.
  - **Rotation:** the photos cross-fade every 7 s and the verse and announcement rotate every 9 s, both disabled under `prefers-reduced-motion`.
  - The ticker uses a CSS animation only.
- [ ] **Step 5: Run.** Expected: 12 passed.
- [ ] **Step 6: Visual check.** Run `pnpm --filter hub-agent dev`, with `MASJID_DATA_DIR=fixtures` and `fixtures/current.json` symlinked to the sample, and open `http://localhost:8080/tv` at 1920 × 1080. Compare it side by side with `langit-nusantara.html`, and save a screenshot to `docs/hardware-test/screen-reference.png`. Expected: the same layout, colours and type, and no network requests to other hosts in the devtools Network tab.
- [ ] **Step 7: Commit.** `git commit -m "feat(screen): Langit Nusantara TV page"`

### Task 8: Hub device install, kiosk and services

**Files:**
- Create: `devices/hub/install.sh`, `devices/hub/systemd/*`, `devices/hub/config/*`
- Test: `devices/hub/test/install.bats` (bats-core, run in CI on Debian Bookworm arm64 with `--dry-run`)

**Interfaces:**
- Consumes: the built `apps/hub-agent` (`node dist/main.js`) and `apps/screen/dist`.
- Produces:
  - `install.sh [--dry-run]`, which is idempotent and installs to `/opt/masjid/{agent,screen}`, with data in `/var/lib/masjid`
  - the units `masjid-agent.service`, `masjid-kiosk.service` and `masjid-renderer-restart.timer`
  - Config details:
    - **DS3231:** `dtoverlay=i2c-rtc,ds3231` appended to `/boot/firmware/config.txt` (only if not present), with `fake-hwclock` removed.
    - **zram:** zram-tools with `ALGO=zstd`, `PERCENT=50`.
    - **watchdog:** systemd `RuntimeWatchdogSec=15`.

- [ ] **Step 1: Write the failing bats tests** (dry-run prints the actions it would take):
  - `adds ds3231 overlay once`: running twice prints the config.txt change only on the first run
  - `kiosk unit restarts always`: `masjid-kiosk.service` contains `Restart=always`, and its `ExecStart` runs `cage -- cog http://localhost/tv?screen=main`
  - `nightly timer at 01:00`: `OnCalendar=*-*-* 01:00:00`
  - `restart skips quiet`: `masjid-renderer-restart.service` runs a script that `curl`s `/api/quiet` and exits 0 without restarting when the answer is `{"quiet":true}`. Test this with a stub `curl` on `PATH`.
  - `agent memory capped`: `masjid-agent.service` has `MemoryMax=200M`, a hard ceiling above the 150 MB target
- [ ] **Step 2: Run.** `bats devices/hub/test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Install packages: `cage cog zram-tools i2c-tools curl nodejs` (Node 22 from NodeSource), and enable auto-login for the `kiosk` user.
  - **Fallback renderer:** if the env file `/etc/masjid/renderer` contains `chromium`, the kiosk unit runs `chromium --kiosk --noerrdialogs --disable-features=Translate --js-flags=--max-old-space-size=192` instead of cog.
- [ ] **Step 4: Run.** Expected: 5 passed.
- [ ] **Step 5: Check on a real Pi 4 1 GB** with fresh Raspberry Pi OS Lite 64-bit, a DS3231 fitted, and HDMI to a 1080p TV:
  - run `sudo ./install.sh`, reboot, and expect the TV page within 60 s of power-on;
  - pull Ethernet and Wi-Fi, power-cycle, and expect correct times from the RTC;
  - remove the RTC battery and power-cycle, and expect "Jam belum disetel".
- [ ] **Step 6: Commit.** `git commit -m "feat(device): hub install, kiosk and services"`

### Task 9: Hardware test (decision gate for bulk purchase)

**Files:**
- Create: `devices/hardware-test/{ap/*,player/setup-player.sh,loadtest.mjs,memlog.sh,analyse.mjs}`, `docs/hardware-test/results.md`
- Test: `devices/hardware-test/test/analyse.test.ts`

**Interfaces:**
- Consumes: the hub from Task 8, the API routes from Task 6, and `fixtures/media/sample.mp3` (a 64 kbps, 30-minute file).
- Produces:
  - `memlog.sh`: appends one CSV line per minute to `/var/log/masjid/mem.csv`: `ts, MemAvailable_kB, agent_rss_kB, renderer_rss_kB, swap_used_kB, cpu_temp_c`
  - `loadtest.mjs --hub <url> --phones 100 --audio 30 --minutes 30`: uses autocannon for `/tv`, `/api/snapshot` and `/media/*`; 30 clients stream the MP3 with range requests at real-time pace; prints p95 latency and the error count
  - `analyse.mjs <mem.csv>`: returns `{ minAvailableMB, oomEvents, rendererGrowthPct24h, pass: boolean }`

- [ ] **Step 1: Write the failing tests** for `analyse.mjs` using small CSV fixtures:
  - `passes healthy log`: minimum available ≥ 100 MB, no OOM, and renderer growth < 20% within 24 h, gives `pass === true`
  - `fails low memory`: a single row below 100 MB available gives `pass === false`
  - `fails renderer growth`: renderer RSS rising 35% between two nightly restarts gives `pass === false`
- [ ] **Step 2: Run, then implement, then run again.** Expected: 3 passed.
- [ ] **Step 3: Set up the test rig.**
  - The hub runs the test-only hotspot from `ap/` (hostapd, `ap_isolate=1`, WPA2 for the test, no captive portal).
  - The Pi Zero 2 W is prepared with `player/setup-player.sh`: cage + cog at `http://<hub>/tv?screen=women`, Restart=always, and zram.
  - A laptop on the hub's Ethernet runs the load test.
- [ ] **Step 4: Run the 7-day soak.** Keep the hub, the player and both TVs on for 7 days with `memlog.sh` on both devices. Run `loadtest.mjs --phones 100 --audio 30 --minutes 30` once a day at different hours, including during an Ashar quiet period.
- [ ] **Step 5: Analyse and decide.**
  - Run `analyse.mjs` on both logs, and write the results, the load-test numbers, photos of both TVs and these pass criteria into `docs/hardware-test/results.md`:
    - hub: `pass`, p95 latency < 500 ms, 0 errors;
    - player: `pass` with a minimum available above 60 MB, plus a smooth slideshow and video as judged on the TV.
  - **If the hub fails** with WPE: switch `/etc/masjid/renderer` to `chromium` and repeat for 48 h.
  - **If it still fails,** record the decision to use the Pi 5 2 GB, and update spec §5, §10 and §11 in the same commit.
- [ ] **Step 6: Commit.** `git commit -m "test(hardware): 7-day hub and player soak results"`

---

## Self-review notes

- **Spec coverage:**

  | Spec section | Where it's covered |
  |---|---|
  | §7.1 device software | Tasks 6–8 |
  | §7.2 prayer, iqamah, quiet periods, Hijri, clock trust | Tasks 2–4, 6 |
  | §8 visual design and themes | Tasks 5, 7 |
  | §5 hardware and memory | Tasks 8–9 |
  | §12 steps 0–1 | This plan |
  | §7.3–7.10 and §9 | Plans 2–5, listed in the plan sequence at the top |

- **Screen-player clock behaviour** (spec §7.2): "Connecting to hub" and the 24-hour continuation belong to Plan 4, with the player agent. In this plan the player only appears in the hardware test, as a renderer.
