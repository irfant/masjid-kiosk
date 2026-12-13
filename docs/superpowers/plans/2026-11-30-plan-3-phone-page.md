# Plan 3: Phone Page, Quran Reader, Audio and Mosque Wi-Fi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A worshipper joins the mosque's Wi-Fi and their phone opens a page from the hub, with nothing to install. The page shows the same information as the hall TV, plus a Quran reader (Arabic with Indonesian and English translation, per-ayah recitation), sermon and class recordings, the class schedule, the agenda, photos and short videos. The hotspot gives no route to the internet, to other phones, or to the hub's admin functions.

**Architecture:**
- **Phone page:** `apps/phone` is a new plain-TypeScript page bundle (no SPA framework), served by the hub at `/m`. It uses hash routes (`#/quran/2`) so the hub serves one HTML file. DOM code shared with the TV moves to a new package, `packages/web`.
- **Quran data:** `packages/quran` fetches the Tanzil Uthmani text and two translations at build time from pinned URLs with pinned SHA-256s. It turns them into one small JSON file per surah, which ships inside the phone bundle. Recitation audio is a separate, optional per-ayah download that lives in the hub's data directory.
- **Content:** the snapshot gains recordings (`content.audio`), a phone-size video variant per video, and time windows on news. The cloud gains audio uploads, the in-browser 480p video variant, and per-mosque hotspot settings. Hotspot settings reach the hub in the device sync answer, never in the snapshot that phones can read.
- **Hub:** the agent serves `/m`, the Quran files and recordings with range requests. It answers phones' connectivity checks so the sign-in sheet opens the page, restricts admin routes to the hub itself, and reports an anonymous phone count. A root-owned helper, `masjid-net`, writes the hostapd, dnsmasq, nftables and avahi configuration for the spec's two supported network setups.

**Tech Stack:**
- Plain TypeScript and esbuild, as in `apps/screen`.
- Vitest with happy-dom.
- `@fontsource/amiri-quran`, SIL OFL, for the reader.
- Mediabunny, MPL-2.0, for the in-browser 480p video variant through WebCodecs.
- hostapd, dnsmasq, nftables and avahi-daemon from Raspberry Pi OS, tested with bats in a staged root as in Plan 1.
- Playwright for the end-to-end run.

**Spec:** `docs/specs/2026-11-22-masjid-kiosk-design.md`, especially §2 goal 2, §3, §4, §7.3 Local Wi-Fi and phone page, §7.6 Uploads, §7.8 content licences, §7.10, §8 phone layout, §9 Quran and audio, and §12 step 3.
- Plans 1 and 2 are complete on `main`.
- Final-review notes carried into this plan: M3 (news from/until enforced by the hub) and M7 (`/api/pairing` must not be reachable from the hotspot).

**Plan-level calls to flag to the product owner:**
1. **Quran text and translations are not committed to the repository.**
   - **What:** a build script downloads them from Tanzil (Uthmani text, `id.indonesian` Kemenag and `en.sahih` Saheeh International) at pinned URLs, checks pinned SHA-256s, and caches them in a gitignored directory. Device builds include them.
   - **Why:** spec §9 says written permission is still to be confirmed before the pilot. Keeping the files out of the public repository means nothing is redistributed from it before then.
   - **Effect:** a fresh clone needs internet once to build the reader. Tests use a small synthetic fixture.
2. **Default reciter: Mishary Rashid Alafasy, 64 kbps per-ayah files from EveryAyah, about 1 GB, subject to the same permission check.**
   - The reciter is one setting (`MASJID_QURAN_RECITER`, default `Alafasy_64kbps`).
   - The hub never downloads the audio on its own. An installer runs `masjid-quran-audio fetch`, or the Plan 4 image includes it.
   - Without the files, the reader works and hides the play buttons.
3. **The phone video variant is made with WebCodecs (Mediabunny), not ffmpeg.wasm** (spec §7.6 suggests ffmpeg.wasm only as an example).
   - **Why:** it downloads about 30× less to the committee member's phone, and encoding is hardware-accelerated.
   - **Fallback:** a browser that can't encode H.264 uploads only the original. That video then stays off the phone page, which says so.
4. **Phones' connectivity checks always get "sign-in required", never "internet OK".**
   - **Why:** if a phone believes the hotspot has internet, it sends its other apps' traffic there, and the worshipper's WhatsApp stops working inside the mosque.
   - **Effect:** iOS and Android keep showing the sign-in sheet, which hosts the page. The page tells people how to reopen it.
   - Behaviour differs between phone models, so the field checklist in `docs/hardware-test/phones.md` must be run on real iPhones and Android phones before the pilot.
5. **Hotspot addressing is `10.80.0.1/22`, with DHCP leases of 30 minutes,** in both setups.
   - **Why:** 1,000 addresses and short leases keep a busy Friday, with hundreds of phones passing through, from running out of addresses.
6. **A hotspot name and optional password are per-mosque dashboard settings.**
   - They travel in the authenticated device sync answer and are written by the root helper. They are not in the snapshot, which `/api/snapshot` serves to phones.
   - The default name is `Masjid <name> – Info`, trimmed to 32 bytes.
7. **The internet uplink (choosing Ethernet, mosque Wi-Fi or a phone hotspot) is still Plan 4's setup page.**
   - In Plan 3, `masjid-net` is told the setup (`small` or `large`) on the command line. The uplink is whatever NetworkManager already has.

## Global Constraints

- **Everything from Plans 1 and 2 still holds:** AGPL-3.0-only, TS strict, ESM, Node ≥ 22, `corepack pnpm@9.15.0`, Supabase CLI through `corepack pnpm@9.15.0 exec supabase …`, dev accounts never printed, and commit messages ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Phone page weight:**
  - `apps/phone` JS is at most **60 KB gzipped** and CSS at most **25 KB gzipped** (fonts excluded). A bundle test enforces both.
  - Nothing in `apps/phone/dist` loads from another host.
  - Every asset except `index.html` has a content hash in its file name and is served `Cache-Control: public, max-age=31536000, immutable`. `index.html` is `no-cache`.
  - `.br` and `.gz` copies are built next to each asset.
- **Phone layout:**
  - It is usable from **320 px** wide.
  - Touch targets are at least **44 × 44 px**.
  - Body text is at least 16 px, and Arabic in the reader defaults to 28 px.
  - WCAG 2.1 AA contrast in every theme period.
  - It follows the approved Langit Nusantara phone layout (§8): a header with the mosque name, a hero card and a prayer strip, bento tiles (Quran, Kajian, Rekaman, Galeri, Video), then cards for the verse, sermon, agenda and announcement. The tabs are Beranda, Al-Qur'an and Kajian.
- **Language:** Indonesian by default and English by toggle, remembered in `localStorage` (`masjid.lang`).
  - Every phone string lives in `apps/phone/src/strings.ts` with both languages; a type enforces parity.
  - Content uses the snapshot's `{id,en}` text, with Indonesian as the fallback when the English is empty.
- **No personal data:**
  - The phone page sets no cookies, sends no analytics, and stores only `masjid.lang`, `masjid.fontSize`, `masjid.translation` and `masjid.lastRead` in `localStorage`.
  - The hub logs no client IPs or MAC addresses for phone requests (request logging stays off).
  - The phone count is a number only.
- **Quran:**
  - The Arabic text is exactly the pinned Tanzil Uthmani file, unmodified, with Tanzil's notice in the About page.
  - Translation and reciter credits appear in the reader and on the About page.
  - No sponsor or announcement content appears in the reader (§7.9).
- **Audio:**
  - Recordings must be MP3 or M4A, at most **100 MB**.
  - The hub serves `/media/*` and `/quran-audio/*` with HTTP range requests.
- **Phone video variant:** H.264 MP4, at most 854 × 480, about 1 Mbps video, AAC 64 kbps audio, made in the uploader's browser.
- **Network:**

  | Item | Value |
  |---|---|
  | Hub address on the hotspot | `10.80.0.1/22` |
  | DHCP range | `10.80.0.20`–`10.80.3.250`, lease `30m` |
  | Hotspot band and channel | 2.4 GHz, channel 6 by default, `hw_mode=g`, `ieee80211n=1` |
  | Built-in hotspot client limit | `max_num_sta=20` |
  | Client isolation | `ap_isolate=1` |
  | Forwarding | `net.ipv4.ip_forward=0`, `net.ipv6.conf.all.forwarding=0` |
  | Ports open from the hotspot side | UDP 67, UDP/TCP 53, UDP 5353 (mDNS), TCP 80 |
  | Other traffic from the hotspot side | rejected (TCP reset or ICMP), so phones don't hang |
  | Portal address | `http://10.80.0.1/m` |
  | Local name | `masjid.local` |

- **Admin routes (`/api/pairing`, and future setup routes) answer only when the request's local address is loopback.** Anything else gets 404.
- **Local ports:** the hub agent dev server stays on 8080. The phone dev page is served by the same agent at `http://localhost:8080/m`.

## Review Focus

These failure modes span tasks; each is pinned by a test in the task named.

1. **The hotspot must never reach the internet, other phones or the hub's admin functions.**
   - Pinned by Task 6 `admin routes 404 from a non-loopback address`, Task 9 `nftables rejects everything but DHCP, DNS, mDNS and HTTP on the hotspot interface` and `forwarding is off`, and Task 9 `hostapd has ap_isolate=1`.
2. **A phone that is offline, on a captive sheet, or on a weak signal still gets a working page fast.**
   - Pinned by Task 6 `snapshot answers 304 for a matching ETag` and `serves precompressed assets`, Task 7 `renders from a cached snapshot when /api/snapshot fails`, and Task 7 bundle size limits.
3. **The Quran text shown is exactly the pinned source, and a missing download degrades gracefully.**
   - Pinned by Task 4 `build fails on a checksum mismatch` and `surah files round-trip the source text byte for byte`, Task 8 `reader shows "not installed" when the index is missing`, and Task 8 `play buttons hidden when recitation audio is absent`.
4. **No worshipper data leaves the phone or is kept on the hub.**
   - Pinned by Task 7 `stores only the four allowed localStorage keys`, Task 6 `phone requests are not logged`, and Task 6 `phone count is a number from active leases only`.
5. **Hotspot settings stay private and a bad value can't break the network.**
   - The password never appears in `/api/snapshot`. An invalid SSID or password is refused in the dashboard, and the helper keeps the last good configuration.
   - Pinned by Task 2 `snapshot never contains network settings`, Task 3 `rejects SSID over 32 bytes and passwords outside 8–63`, and Task 9 `invalid network.json leaves the previous config in place`.

---

## File Structure

```
packages/core/src/snapshot.ts          content.audio, photos[].phone, news windows (Task 1)
packages/cloud/src/{types,snapshot-builder,cloud-db,device-api}.ts   audio rows, variants, network settings (Task 2)
supabase/migrations/20261130000001_phone.sql   media kind audio + variant_of, audio_items, mosque_settings.network (Task 2)
supabase/tests/audio_items.sql         pgTAP (Task 2)
apps/dashboard/src/app/(app)/m/[mosqueId]/rekaman/...   recordings page (Task 3)
apps/dashboard/src/lib/media/video-variant.ts           Mediabunny 480p variant (Task 3)
apps/dashboard/src/app/(app)/m/[mosqueId]/profil/...    hotspot name/password (Task 3)
apps/dashboard/src/app/preview/[mosqueId]/m/...         phone preview (Task 10)
packages/quran/
  sources.json                         pinned URLs + sha256 + licence text per source
  scripts/fetch.mjs                    download into .cache/quran (gitignored), verify sha256
  src/build.ts                         buildQuranData(srcDir, outDir) → index.json + surah/NNN.json
  test/fixtures/                       synthetic 2-surah source files
packages/web/src/{theme-apply,pattern,arc,dom}.ts       shared DOM code moved from apps/screen (Task 5)
packages/web/fonts.mjs                 font bundling helper moved from apps/screen/build.mjs (Task 5)
apps/phone/
  index.html, build.mjs, src/main.ts, src/router.ts, src/strings.ts, src/data.ts,
  src/views/{home,classes,agenda,audio,gallery,video,about,quran-list,quran-surah}.ts,
  src/player.ts, src/styles.css, test/*.test.ts
apps/hub-agent/src/{server,phone-routes,captive,leases,quran-audio}.ts   (Task 6)
apps/hub-agent/src/cloud/network.ts    writes <data>/network.json from the sync answer (Task 6)
devices/hub/net/{masjid-net,hostapd.conf.in,dnsmasq.conf.in,nftables.conf.in,avahi.conf.in}  (Task 9)
devices/hub/systemd/{masjid-net.path,masjid-net.service}                                     (Task 9)
devices/hub/test/net.bats              (Task 9)
docs/hardware-test/phones.md           field checklist for captive behaviour on real phones (Task 9)
devices/hardware-test/loadtest.mjs     phone-page mix (Task 10)
```

---

### Task 1: Snapshot additions in core

**Files:**
- Modify: `packages/core/src/snapshot.ts`, `packages/core/src/status.ts` (or a new `packages/core/src/visible.ts`)
- Modify: `apps/screen/src/tiles.ts` (news ticker reads the new shape)
- Modify: `fixtures/sample-snapshot.json`, `devices/hardware-test/make-soak-snapshot.mjs`
- Test: `packages/core/test/snapshot.test.ts`, `packages/core/test/visible.test.ts`, `apps/screen/test/render.test.ts`

**Interfaces:**
- Produces:
  - `content.audio: Array<{ file: string; title: LocalText; speaker: string; date?: string /* YYYY-MM-DD */; kind: 'sermon'|'class'|'other'; durationS?: number; bytes: number }>`, default `[]`. `file` must end in `.mp3` or `.m4a`.
  - `content.photos[i].phone?: string`, allowed only on `kind: 'video'`, ending `.mp4`.
  - `content.news: Array<{ text: LocalText; from?: isoTimestamp; until?: isoTimestamp }>`. This replaces `Array<LocalText>`; nothing is deployed, so there is no compatibility shim.
  - `visibleNews(s: Snapshot, now: Date): LocalText[]` and `visibleAnnouncements(s, now, screenKey)` (move the existing announcement filter here if it lives in `apps/screen`). The TV and the phone both use them.

- [ ] **Step 1: Write the failing tests:**
  - `snapshot.test.ts`: `accepts audio items`, `rejects audio with a non-mp3/m4a file`, `phone variant only on video items`, `news items carry optional windows`.
  - `visible.test.ts`: `news before from and after until is hidden`, `announcement windows and screen targeting` (moved from screen tests if present).
- [ ] **Step 2: Run** `corepack pnpm@9.15.0 vitest run packages/core`. Expected: FAIL.
- [ ] **Step 3: Implement the schema and helpers.** Update the fixture and the soak snapshot generator: two audio items, one video with a `phone` variant, and one news item with a window.
- [ ] **Step 4: Update `apps/screen/src/tiles.ts`** so the ticker uses `visibleNews`. Add a render test: `ticker hides news outside its window`.
- [ ] **Step 5: Run** `corepack pnpm@9.15.0 vitest run packages/core apps/screen && corepack pnpm@9.15.0 typecheck`. Expected: PASS, with only the cloud builder failing typecheck (fixed in Task 2). If so, commit with Task 2; otherwise commit now.

### Task 2: Database, builder and device API for recordings, variants and hotspot settings

**Files:**
- Create: `supabase/migrations/20261130000001_phone.sql`, `supabase/tests/audio_items.sql`
- Modify: `supabase/seed.sql`, `scripts/seed-media.mjs`, `packages/cloud/src/{types,snapshot-builder,cloud-db,device-api}.ts`
- Test: `packages/cloud/test/{snapshot-builder,device-api,cloud-db.contract}.ts`, `packages/cloud/test/cloud.int.test.ts`

**Interfaces:**
- Consumes: Task 1's schema.
- Produces:
  - **SQL:**
    - `media.kind` gains `'audio'` with `ext in ('mp3','m4a')`; the kind/ext check becomes: video ⇔ mp4, audio ⇔ mp3/m4a.
    - `media.variant_of uuid null` references a video media row of the same owner. A variant row is `kind='video'`, `in_rotation=false`, and at most one per original (unique index).
    - `media.duration_s integer null`.
    - `audio_items(id, mosque_id not null, media_id not null → media(id, mosque_id), kind check in ('sermon','class','other'), title_id not empty, title_en default '', speaker default '', date date null, created_at)`.
    - `mosque_settings.network jsonb not null default '{}'` with shape `{ "ssid"?: string, "password"?: string|null }`.
    - RLS on `audio_items` mirrors `sermons`. Grants are explicit. The audit trigger is attached. The `network` column is readable and writable by owners only (canManage); editors can't see the password.
  - **TS:**
    - `AudioItemRow`; `MosqueContent.audio: Array<AudioItemRow & { media: MediaRow }>`.
    - `MediaRow.variant_of`, `MediaRow.duration_s`.
    - `buildSnapshot` emits `content.audio`, sorted newest `date` first then `created_at`, limited to 200. It emits `photos[].phone` from the variant row and includes variant and audio files in the published media list.
    - `CloudDb.mosqueNetwork(mosqueId): Promise<{ ssid: string; password: string | null }>`, with the default SSID `Masjid ${name} – Info` trimmed to 32 UTF-8 bytes on a character boundary.
    - `deviceSync` and `deviceHeartbeat` answers gain `network: { ssid: string; password: string | null }`.
    - The loader's audio read is filtered and bounded like the Plan 2 I5 fixes (newest 200).

- [ ] **Step 1: Write the failing pgTAP file `audio_items.sql`:**
  - `another mosque cannot read or write audio_items`;
  - `editor cannot read mosque_settings.network`;
  - `variant must be same owner and video`;
  - `audio media requires mp3 or m4a`.
- [ ] **Step 2: Write the failing unit tests:**
  - `builder emits audio newest first and includes their files in media`;
  - `builder sets phone variant on video photos`;
  - `snapshot never contains network settings` (serialize the built snapshot and assert neither the SSID nor the password string appears);
  - `deviceSync returns network with default ssid`;
  - `default ssid is trimmed to 32 bytes without splitting a character`.
- [ ] **Step 3: Run** `corepack pnpm@9.15.0 exec supabase test db` and `corepack pnpm@9.15.0 vitest run packages/cloud`. Expected: FAIL.
- [ ] **Step 4: Write the migration,** run `corepack pnpm@9.15.0 exec supabase db reset`, then implement the TS changes.
  - Seed: Masjid Al-Ikhlas gets two short audio items, generated as silent MP3s by `scripts/seed-media.mjs` with no binary in git (for example a valid MPEG frame repeated), and a network SSID.
- [ ] **Step 5: Run** the pgTAP suite, `corepack pnpm@9.15.0 vitest run packages/cloud`, `corepack pnpm@9.15.0 test:int` and `corepack pnpm@9.15.0 typecheck`. Expected: PASS.
- [ ] **Step 6: Commit.**

### Task 3: Dashboard: recordings, phone video variant, hotspot settings, phone count

**Files:**
- Create: `apps/dashboard/src/app/(app)/m/[mosqueId]/rekaman/{page.tsx,form.tsx}`, `apps/dashboard/src/lib/audio/{actions,data}.ts`, `apps/dashboard/src/lib/media/video-variant.ts`
- Modify: `apps/dashboard/src/lib/media/{actions,limits,route,declaration}.ts`, the media upload client component, `profil` page and actions, `layar` page, sidebar navigation, `src/i18n/{id,en}.ts`
- Test: `apps/dashboard/test/audio-actions.test.ts`, `apps/dashboard/test/video-variant.test.ts`, `apps/dashboard/test/network-actions.test.ts`, `apps/dashboard/e2e/recordings.spec.ts`

**Interfaces:**
- Consumes: Task 2's tables and `MediaRow` fields; the existing presign/complete media flow (per-owner keys, server sha256 check).
- Produces:
  - `makePhoneVariant(file: File, onProgress?: (f: number) => void): Promise<File | null>`. It returns `null` when `VideoEncoder` is missing or H.264 isn't supported (`VideoEncoder.isConfigSupported`). Output: ≤ 854 × 480 keeping aspect, 1,000,000 bps video, AAC 64 kbps.
  - Upload limits: audio `mp3|m4a` up to 100 MB, video variant ≤ 50 MB.
  - `saveNetwork(mosqueId, { ssid, password })` server action, owner only.
    - SSID: 1–32 UTF-8 bytes, no control characters.
    - Password: empty (open network) or 8–63 printable ASCII.
    - The password is never echoed back to the page after saving; the form shows "Kata sandi tersimpan" with a Clear button.

- [ ] **Step 1: Write the failing tests:**
  - `audio-actions.test.ts`: `creates an audio item for own mosque`, `rejects another mosque's media id`, `rejects non-audio media`.
  - `network-actions.test.ts`: `rejects SSID over 32 bytes and passwords outside 8–63`, `editor cannot save network`, `password is not returned`.
  - `video-variant.test.ts`: `returns null without VideoEncoder` and `returns null when H.264 is unsupported`, with stubbed globals. The real encode is covered by e2e in Chromium.
- [ ] **Step 2: Run** `corepack pnpm@9.15.0 vitest run apps/dashboard`. Expected: FAIL.
- [ ] **Step 3: Implement the "Rekaman" (Recordings) page** at 360 px:
  - List newest first, with title, kind, speaker, date and duration.
  - Upload: pick a file, read its duration from an `Audio` element's metadata, upload, then save the item.
  - Edit and delete. Deleting removes the media row when no other item uses it.
  - Add it to the sidebar under Konten after Kajian.
- [ ] **Step 4: In the media uploader, after a video passes the existing checks, call `makePhoneVariant`.**
  - Upload the result as a variant row (`variant_of` = the original).
  - Show progress ("Menyiapkan versi ponsel… 40%").
  - On `null`, save the original only and show "Video ini tidak tampil di ponsel karena peramban ini tidak bisa membuat versi ponsel. Unggah dari Chrome di komputer untuk menambahkannya."
  - Deleting a video deletes its variant.
- [ ] **Step 5: Profil page:** add a "Wi-Fi masjid" section (owner only) with the network name and an optional password, explained in plain words. Layar page: show "Ponsel terhubung: N" from the hub's latest heartbeat `health.phones` (Task 6), or "—" when there is none.
- [ ] **Step 6: Write the e2e test `recordings.spec.ts`:**
  - Upload a small MP3 fixture generated in global setup.
  - It appears in the list, and the published snapshot (via `/preview/<id>/api/snapshot`) contains it.
  - Upload a tiny MP4 (generated with Mediabunny in the browser or a checked-in < 100 KB fixture made by a script) and assert a variant row exists.
- [ ] **Step 7: Run** `corepack pnpm@9.15.0 vitest run apps/dashboard`, `corepack pnpm@9.15.0 typecheck` and `corepack pnpm@9.15.0 e2e -- recordings.spec.ts media.spec.ts settings.spec.ts`. Expected: PASS. Save 360 px screenshots of Rekaman and Profil (Wi-Fi) to `docs/plan-3-preview/`.
- [ ] **Step 8: Commit.**

### Task 4: Quran data package

**Files:**
- Create: `packages/quran/{package.json,tsconfig.json,sources.json,scripts/fetch.mjs,src/build.ts,src/types.ts,src/index.ts}`, `packages/quran/test/{build.test.ts,fixtures/*}`
- Modify: `.gitignore` (`.cache/`), root `README.md` (one line: the reader needs `corepack pnpm@9.15.0 --filter @masjid/quran fetch` once)

**Interfaces:**
- Produces:
  - `type QuranIndex = { version: 1; text: SourceCredit; translations: Array<{ id: 'id'|'en'; name: string; credit: SourceCredit }>; surahs: Array<{ n: number; ayahs: number; ar: string; tr: string; en: string; type: 'Meccan'|'Medinan' }> }`.
  - `type SurahFile = { n: number; ayahs: Array<{ a: number; ar: string; id: string; en: string }> }`.
  - `type SourceCredit = { title: string; url: string; licence: string }`.
  - `buildQuranData(srcDir: string, outDir: string): Promise<{ surahs: number; ayahs: number }>`. It writes `outDir/index.json` and `outDir/surah/NNN.json`, where NNN is zero-padded to 3.
  - `sources.json` holds one entry each for `quran-uthmani.txt` (Tanzil, `txt-2` format, `sura|aya|text`), `id.indonesian.txt`, `en.sahih.txt` and `quran-data.xml` (surah metadata). Each has `url`, `sha256` and `licence`.
    - The implementer fetches each once, records the sha256 and checks that the line counts are 6,236 ayahs.
    - Comment and licence lines in Tanzil files (starting `#`) are skipped by the parser, never altered.
  - `fetch.mjs` downloads into `.cache/quran/`, skips files already present with the right sha256, and exits non-zero naming the file on a mismatch.
  - `pnpm --filter @masjid/quran build:data` runs `buildQuranData('.cache/quran', 'dist')`.

- [ ] **Step 1: Write a synthetic fixture:** 2 surahs (3 and 2 ayahs) with made-up Arabic-script strings, translations and a minimal `quran-data.xml`, in the same formats as Tanzil.
- [ ] **Step 2: Write the failing tests:**
  - `builds index and surah files from fixture`;
  - `surah files round-trip the source text byte for byte` (rejoining the `ar` fields gives exactly the source lines);
  - `skips # comment lines`;
  - `fails when a translation has a different ayah count`;
  - `build fails on a checksum mismatch` (the fetch module's `verify(path, sha256)` is exported and tested).
- [ ] **Step 3: Run** `corepack pnpm@9.15.0 vitest run packages/quran`. Expected: FAIL.
- [ ] **Step 4: Implement it.** Run `fetch` and `build:data` for real once. Confirm 114 surahs and 6,236 ayahs and record the sha256s in `sources.json`. Do not commit `.cache/` or `dist/`.
- [ ] **Step 5: Run** the tests again. Expected: PASS. Commit.

### Task 5: Shared web package and the phone page shell

**Files:**
- Create: `packages/web/{package.json,tsconfig.json,src/index.ts,fonts.mjs}`; move `apps/screen/src/{theme-apply,pattern,arc}.ts` there and add `src/dom.ts` (tiny `h()` element helper and `esc()`).
- Create: `apps/phone/{package.json,tsconfig.json,build.mjs,index.html,src/main.ts,src/router.ts,src/strings.ts,src/data.ts,src/styles.css}`, `apps/phone/test/{bundle,router,data,strings}.test.ts`
- Modify: `apps/screen/build.mjs` and imports to use `@masjid/web`; root `package.json` build order

**Interfaces:**
- Consumes: `@masjid/core` (`parseSnapshot`, `prayerTimes`/`screenStatus` as the TV uses them, `visibleNews`, `visibleAnnouncements`), `@masjid/web`.
- Produces:
  - **`apps/phone/dist`:** `index.html`, `assets/app.<hash>.js`, `assets/app.<hash>.css`, fonts, the `quran/` data copied from `packages/quran/dist` when it exists, and a `.br`/`.gz` for each text asset.
  - **`loadSnapshot(): Promise<{ snapshot: Snapshot; stale: boolean } | null>`** in `data.ts`.
    - It fetches `api/snapshot` relative to `<meta name="masjid-api-base">`, as the TV does.
    - On success it keeps the last good snapshot in memory and in `sessionStorage`, not `localStorage`, so nothing persists past the visit.
    - On failure it returns the cached snapshot with `stale: true`.
  - **`Router`:** `route(hash: string): { view: 'home'|'quran'|'surah'|'classes'|'agenda'|'audio'|'gallery'|'video'|'about'; n?: number; a?: number }`. Unknown routes go to home.
  - **`t(key, lang)`** from `strings.ts`. `getLang()` and `setLang()` read and write `masjid.lang`.

- [ ] **Step 1: Move the shared modules to `packages/web`.** Run `corepack pnpm@9.15.0 vitest run apps/screen` and `corepack pnpm@9.15.0 --filter @masjid/screen build`. Expected: PASS, with the TV bundle test unchanged. Commit ("refactor: shared web package").
- [ ] **Step 2: Write the failing tests:**
  - `router.test.ts`: `routes #/quran/2/5 to surah 2 ayah 5`, `unknown hash goes home`.
  - `data.test.ts`: `renders from a cached snapshot when /api/snapshot fails`, `stale flag set on cache`.
  - `strings.test.ts`: `every key has id and en`.
  - `bundle.test.ts`: JS ≤ 60 KB gz, CSS ≤ 25 KB gz, no `http(s)://` references to other hosts, hashed names, `.br` and `.gz` present.
- [ ] **Step 3: Run** `corepack pnpm@9.15.0 vitest run apps/phone`. Expected: FAIL.
- [ ] **Step 4: Implement the shell:**
  - `index.html` with the api-base meta, `lang`, `viewport width=device-width`, `theme-color`.
  - Header with the mosque name and the logo (the eight-point star when there is no logo).
  - Bottom tab bar: Beranda, Al-Qur'an, Kajian.
  - Language toggle.
  - A thin "Data terakhir: <time>" banner when `stale`.
  - Theme colours from the snapshot's theme and current sky period through `@masjid/web`.
  - Fonts: Plus Jakarta Sans, Bricolage Grotesque, Noto Naskh Arabic, and Amiri Quran (add `@fontsource/amiri-quran` to `fonts.mjs`).
- [ ] **Step 5: Run** the tests and builds. Expected: PASS. Commit.

### Task 6: Hub agent: phone routes, captive portal, admin separation, phone count, network settings

**Files:**
- Create: `apps/hub-agent/src/{phone-routes,captive,leases,local-only}.ts`, `apps/hub-agent/src/cloud/network.ts`
- Modify: `apps/hub-agent/src/{server,config,main}.ts`, `apps/hub-agent/src/cloud/{sync,heartbeat,agent}.ts`, `packages/cloud/src/types.ts` (`DeviceHealth.phones?: number | null`) and the heartbeat input schema, `apps/hub-agent/package.json` (dev scripts set `MASJID_PHONE_DIR`)
- Test: `apps/hub-agent/test/{phone-routes,captive,leases,network}.test.ts`, `server.test.ts`

**Interfaces:**
- Consumes:
  - Task 5 `apps/phone/dist` layout.
  - Task 2 `network` in sync and heartbeat answers.
  - The existing `SnapshotStore`, `buildServer` and `startCloud`.
- Produces:
  - **Config:**
    - `MASJID_PHONE_DIR`, default `/opt/masjid/phone`.
    - `MASJID_QURAN_AUDIO_DIR`, default `<data>/quran-audio`.
    - `MASJID_QURAN_RECITER`, default `Alafasy_64kbps`.
    - `MASJID_PORTAL_URL`, default `http://10.80.0.1/m`.
    - `MASJID_LEASES_FILE`, default `/var/lib/misc/dnsmasq.leases`.
    - `MASJID_HUB_NAMES`, default `masjid.local,10.80.0.1,localhost,127.0.0.1`, plus the machine hostname.
  - **Routes:**
    - `GET /m`: `index.html`, `no-cache`.
    - `GET /m/assets/*` and `GET /m/quran/*`: precompressed (`preCompressed: true`), immutable.
    - `GET /quran-audio/<reciter>/<SSSAAA>.mp3`: range requests, immutable.
    - `GET /api/quran-audio`: `{ reciter: string | null }`, which is null when the directory for the configured reciter is missing or holds fewer than 6,236 files.
    - `GET /api/snapshot` gains `ETag: "v<version>"`. It answers 304 to a matching `If-None-Match`, and serves a gzip body computed once per version when the client accepts gzip.
    - `GET /` redirects 302 to `/m`.
  - **Captive portal:** `captiveHook(names: Set<string>, portalUrl: string)` is a Fastify `onRequest` hook. A request whose `Host` (without port) is not in `names` gets 302 to `portalUrl` with `Cache-Control: no-store`. That includes `captive.apple.com/hotspot-detect.html`, `connectivitycheck.gstatic.com/generate_204` and `www.msftconnecttest.com/connecttest.txt`.
  - **Local-only routes:** `localOnly()` is a preHandler that answers 404 unless `req.socket.localAddress` is a loopback address (`127.0.0.0/8`, `::1`, `::ffff:127.0.0.1`). It is applied to `/api/pairing` and is the hook later setup routes use.
  - **Phone count:** `countPhones(leasesText: string, nowS: number): number` counts dnsmasq lease lines whose expiry is in the future and whose IP is in `10.80.0.0/22`. The heartbeat sends `phones`, or `null` when the file is unreadable. Screen players are not paired until Plan 4, which subtracts them from this count.
  - **Network file:** `writeNetworkSettings(dataDir, network): Promise<boolean>` atomically writes `<data>/network.json` as `{ ssid, password }`, mode 0600, only when the content changed. It returns whether it changed. The root helper (Task 9) watches this file.
  - **Logging:** the request logger stays off. No log line includes a client IP. A test asserts that a phone request produces no log line with the remote address.

- [ ] **Step 1: Write the failing tests:**
  - `captive.test.ts`: `apple probe redirects to portal`, `android generate_204 redirects`, `windows probe redirects`, `own names pass through`, `port in Host is ignored`.
  - `server.test.ts`: `admin routes 404 from a non-loopback address` (inject with a remote socket and a local address of 10.80.0.1, which Fastify `inject` supports through the `remoteAddress`/server bind; if `inject` can't set `localAddress`, listen on a non-loopback interface in the test or unit-test `isLoopback()` and the hook separately), `/api/pairing works from loopback`, `phone requests are not logged`.
  - `phone-routes.test.ts`: `serves /m with no-cache`, `serves precompressed assets with immutable caching`, `range request on quran audio returns 206`, `snapshot answers 304 for a matching ETag`, `quran-audio reports null when files are incomplete`.
  - `leases.test.ts`: `phone count is a number from active leases only` (expired lines and addresses outside the subnet are excluded).
  - `network.test.ts`: `writes network.json 0600 only on change`.
- [ ] **Step 2: Run** `corepack pnpm@9.15.0 vitest run apps/hub-agent`. Expected: FAIL.
- [ ] **Step 3: Implement it.** Without `MASJID_CLOUD_URL` and without a phone dir, Plan 1 behaviour is unchanged: `/tv` and the existing APIs answer as before. A test `plan 1 routes unchanged without phone dir` pins this.
- [ ] **Step 4: Run** `corepack pnpm@9.15.0 vitest run apps/hub-agent` and `corepack pnpm@9.15.0 typecheck`. Expected: PASS. Commit.

### Task 7: Phone page views

**Files:**
- Create: `apps/phone/src/views/{home,classes,agenda,audio,gallery,video,about}.ts`, `apps/phone/src/player.ts`
- Modify: `apps/phone/src/{main,strings}.ts`, `styles.css`
- Test: `apps/phone/test/{home,classes,audio,about,storage}.test.ts`

**Interfaces:**
- Consumes: Task 5 shell, router, `loadSnapshot` and `t()`; `@masjid/core` prayer and status functions; Task 1 `visibleNews`, `visibleAnnouncements` and `content.audio`; Task 6 `/api/time` and `/api/quran-audio`.
- Produces:
  - `renderHome(s: Snapshot, now: Date, lang): HTMLElement`, and one `render<View>()` per view in the same pattern.
  - `AudioPlayer` in `player.ts`: one shared `<audio>` element.
    - `play(src, title)`, `pause()`, `seek(s)`, `onChange(cb)`.
    - A mini-bar at the bottom of the page with play/pause, a scrubber and the title, which stays visible across routes.
- **Time on the phone:** the page uses the hub's `/api/time` clock, not the phone's.
  - It shows prayer times only when the hub reports `trusted` or `unverified`.
  - When the hub's clock is `untrusted`, it shows "Jam belum disetel / Clock not set" in place of times, as the TV does.
  - The countdown ticks from the offset between the hub time and `Date.now()`, fetched at load and every 5 minutes.
- **Views:**
  - **Home (Beranda):**
    - Hero with the next prayer and its countdown, and the iqamah.
    - Six-prayer strip.
    - Bento tiles linking to Al-Qur'an, Kajian, Rekaman, Galeri and Video. A tile folds away when it has no content, except Al-Qur'an, which is always shown.
    - Verse/hadith card (the first quote, rotating on each visit).
    - Friday sermon card (same visibility rule as the TV: the nearest sermon from today).
    - Agenda card (next 3 events).
    - Announcement card (visible announcements for screen `all`, the phone page being mosque-wide per §7.3).
    - News list.
    - A "Buka di peramban" (open in your browser) hint, shown only when the user agent looks like a captive sheet (`CaptiveNetworkSupport` on iOS, or `wv` without Chrome on Android). It names `http://masjid.local/m` and `http://10.80.0.1/m` and explains that audio may stop in the sign-in window.
  - **Kajian:** the weekly schedule grouped by day starting today, each class with its slot, title and teacher.
  - **Agenda:** all upcoming events.
  - **Rekaman:** recordings grouped by kind (Khutbah, Kajian, Lainnya), newest first, played through `AudioPlayer`, with the duration shown.
  - **Galeri:** photos (images only) with credit and licence under each.
  - **Video:** videos that have a `phone` variant, `<video controls preload="none" playsinline>` with the poster frame left to the browser. It says how many videos are TV-only when some lack a variant.
  - **Tentang (About and credits):**
    - Photo credits.
    - Quran text, translation and reciter credits read from `quran/index.json`.
    - Font licences.
    - Software licence (AGPL-3.0) with the source repository URL from `MASJID_SOURCE_URL`, injected at build as a meta tag with a placeholder default.
    - A privacy line: "Halaman ini tidak menyimpan data Anda."

- [ ] **Step 1: Write the failing tests:**
  - `home.test.ts`: `shows next prayer from hub time`, `shows clock-not-set when hub clock untrusted`, `folds empty tiles but keeps Al-Qur'an`, `captive hint only in captive user agents`.
  - `classes.test.ts`: `groups by day starting today`.
  - `audio.test.ts`: `groups recordings by kind newest first`, `player persists across route change`.
  - `about.test.ts`: `lists photo credits and quran credits`.
  - `storage.test.ts`: `stores only the four allowed localStorage keys` (drive every view and every control, then assert the `localStorage` keys are a subset of the allowed four and `document.cookie` is empty).
- [ ] **Step 2: Run** `corepack pnpm@9.15.0 vitest run apps/phone`. Expected: FAIL.
- [ ] **Step 3: Implement the views.**
- [ ] **Step 4: Run** the tests, `corepack pnpm@9.15.0 --filter @masjid/phone build`, and the bundle test. Expected: PASS within the size limits.
- [ ] **Step 5: Check it in a real browser:**
  - Run `corepack pnpm@9.15.0 --filter @masjid/hub-agent dev` (fixture snapshot) and open `http://localhost:8080/m` at 360 × 780 and 320 × 640.
  - Save screenshots `phone-home.png`, `phone-kajian.png`, `phone-rekaman.png` and `phone-tentang.png` in `docs/plan-3-preview/`.
- [ ] **Step 6: Commit.**

### Task 8: Quran reader and per-ayah recitation

**Files:**
- Create: `apps/phone/src/views/{quran-list,quran-surah}.ts`, `apps/phone/src/recitation.ts`, `apps/hub-agent/src/quran-audio.ts` (CLI `fetch`, bundled as `dist/quran-audio.js`), `apps/hub-agent/test/quran-audio.test.ts`
- Modify: `apps/hub-agent/build.mjs` (second entry), `devices/hub/install.sh` (installs the CLI as `/usr/local/bin/masjid-quran-audio`), `apps/phone/src/strings.ts`
- Test: `apps/phone/test/{quran,recitation}.test.ts`, `devices/hub/test/install.bats` (one case)

**Interfaces:**
- Consumes: Task 4 `QuranIndex` and `SurahFile` at `quran/index.json` and `quran/surah/NNN.json`; Task 6 `/api/quran-audio` and `/quran-audio/<reciter>/SSSAAA.mp3`; Task 7 `AudioPlayer`, which recitation takes over.
- Produces:
  - **`renderQuranList(index, lang, lastRead)`:**
    - Search box filtering by number, transliteration or English name.
    - Each surah shows its number, transliterated name, Arabic name and ayah count.
    - A "Lanjutkan membaca" (continue reading) card from `masjid.lastRead` (`{ n, a }`).
  - **`renderSurah(file, index, opts: { lang, translation: 'on'|'off', fontSize: 'm'|'l'|'xl', reciter: string|null })`:**
    - Ayahs right-to-left in Amiri Quran, with ayah numbers in an end-of-ayah marker and the translation below when on.
    - Bismillah heading for every surah except 1 and 9.
    - Settings sheet with translation on/off (`masjid.translation`) and font size m/l/xl at 28/34/42 px (`masjid.fontSize`).
    - Scrolls to `a` when routed with an ayah.
    - Saves `masjid.lastRead` when an ayah has been in view for 2 s.
  - **`Recitation`:**
    - `playFrom(n, a)` plays the per-ayah files in order through the shared `<audio>`.
    - It preloads the next file, highlights the current ayah (`aria-current="true"`) and scrolls it into view.
    - It stops at the end of the surah.
    - Play buttons appear only when `/api/quran-audio` returns a reciter.
  - **`masjid-quran-audio fetch [--reciter R] [--surahs 1,112-114] [--base URL]`:**
    - Downloads `https://everyayah.com/data/<R>/<SSSAAA>.mp3` into `<data>/quran-audio/<R>/`. `--base` is a test hook.
    - Resumable (`.part` plus Range), 3 parallel requests, retries with backoff.
    - Accepts a file only if its HTTP status is 200 or 206, its size is above 1 KB, and it starts with an MPEG frame sync or an ID3 header.
    - Prints progress as counts only.
    - Exits 0 when every requested file is present.

- [ ] **Step 1: Write the failing tests:**
  - `quran.test.ts`:
    - `reader shows "not installed" when the index is missing`;
    - `lists 114 surahs from index` (fixture index);
    - `bismillah heading except surah 1 and 9`;
    - `translation toggle and font size persist`;
    - `saves lastRead after 2 s in view`.
  - `recitation.test.ts`: `plays ayahs in order and highlights current`, `play buttons hidden when recitation audio is absent`.
  - `quran-audio.test.ts`, against a local fake server: `downloads requested surahs`, `resumes a .part with Range`, `rejects an HTML error page saved as mp3`, `second run downloads nothing`.
- [ ] **Step 2: Run** `corepack pnpm@9.15.0 vitest run apps/phone apps/hub-agent`. Expected: FAIL.
- [ ] **Step 3: Implement it.** Install the CLI in `install.sh` and add a bats case `installs masjid-quran-audio`.
- [ ] **Step 4: Run** the unit tests, `npx --yes bats@1.11.0 devices/hub/test/install.bats` and the phone build. Expected: PASS.
- [ ] **Step 5: Check it in a real browser:**
  - Run `masjid-quran-audio fetch --surahs 1,112-114` into `.dev-hub` or the dev data dir. That is a few hundred KB. Skip it if everyayah.com is unreachable and say so.
  - Open `#/quran`, `#/quran/1` and `#/quran/2/255`.
  - Play surah 1 and check that the highlight follows the recitation.
  - Save screenshots `phone-quran-list.png` and `phone-quran-surah.png`, with Arabic rendered with harakat.
- [ ] **Step 6: Commit.**

### Task 9: Device networking: hotspot, captive DNS, isolation

**Files:**
- Create: `devices/hub/net/masjid-net` (bash), `devices/hub/net/{hostapd.conf.in,dnsmasq.conf.in,nftables.conf.in,avahi-daemon.conf.in,sysctl.conf,nm-unmanaged.conf.in}`, `devices/hub/systemd/{masjid-net.path,masjid-net.service}`, `devices/hub/test/net.bats`, `docs/hardware-test/phones.md`
- Modify: `devices/hub/install.sh` (installs the packages and units; the hotspot is not enabled until `masjid-net setup` runs), `devices/hub/README` or the install section of the root README

**Interfaces:**
- Consumes: Task 6 `<data>/network.json` (`{ ssid, password|null }`); the constants table in Global Constraints.
- Produces:
  - **`masjid-net setup small|large [--channel 1|6|11] [--allow-ssh-uplink] [--dry-run]`**
    - **`small`:** hotspot on `wlan0`, built-in radio. The uplink is `eth0`, or `wlan1` (USB adapter) when present.
    - **`large`:** the hotspot side is `eth0` (external AP, which must be 2.4 GHz-capable with client isolation; documented), and there is no hostapd. The uplink is `wlan0`.
    - Writes `/etc/masjid/net.conf` (`MODE=`, `AP_IF=`, `UPLINK_IF=`, `CHANNEL=`).
    - Renders all configs from templates and enables `hostapd` (small only), `dnsmasq`, `nftables`, `avahi-daemon` and `masjid-net.path`.
    - Marks the AP interface unmanaged in NetworkManager.
  - **`masjid-net apply`:**
    - Reads `/etc/masjid/net.conf` and `/var/lib/masjid/network.json`.
    - Validates the SSID (1–32 bytes) and password (empty or 8–63 printable ASCII, and none of `\n`, `"` or `\`).
    - On invalid input it logs, exits 0 and leaves the previous config in place.
    - When valid, it re-renders `hostapd.conf` and restarts hostapd only when the rendered file changed.
    - `masjid-net.path` runs it on changes to `network.json`.
  - **`masjid-net status`:** prints the mode, interfaces, SSID and whether hostapd and dnsmasq are active. It never prints the password.
  - **Templates:**
    - `dnsmasq`:
      - `interface=<AP_IF>`, `bind-interfaces`, `except-interface=lo`;
      - `dhcp-range=10.80.0.20,10.80.3.250,255.255.252.0,30m`;
      - `address=/#/10.80.0.1`, `no-resolv`, `no-hosts`;
      - `dhcp-option=3` (no default gateway) and `dhcp-option=6,10.80.0.1`;
      - `log-facility=/dev/null` (no per-client logging).
      - **Why no gateway:** phones then never try to route through the hub. This also helps the "no internet" detection.
    - `nftables`: input chain on `<AP_IF>` accepts UDP 67, UDP/TCP 53, UDP 5353 and TCP 80; rejects TCP with a reset and other traffic with ICMP admin-prohibited; forward chain drops everything; the uplink accepts only established/related plus `--allow-ssh-uplink` TCP 22.
    - `hostapd` (small): `ssid2="<ssid>"` (printf-quoted string form, so UTF-8 names work), `hw_mode=g`, `channel=<CHANNEL>`, `ieee80211n=1`, `wmm_enabled=1`, `ap_isolate=1`, `max_num_sta=20`, `country_code=ID`; `wpa=2`, `wpa_key_mgmt=WPA-PSK` and `rsn_pairwise=CCMP` only when a password is set.
    - `avahi`: `allow-interfaces=<AP_IF>`, `host-name=masjid`, publishing `masjid.local`.
    - `sysctl`: forwarding off for IPv4 and IPv6, and IPv6 disabled on the AP interface.
  - **`docs/hardware-test/phones.md`:** a field checklist for iPhone (current and one older iOS) and Android (a Samsung and a low-end Android Go device).
    - Join the open network, and the sign-in sheet opens the page.
    - Audio plays in the sheet and in the browser.
    - Mobile data keeps working for WhatsApp while connected.
    - Closing the sheet, then reopening the page via `masjid.local` and via `10.80.0.1`.
    - The same with a password set.
    - Record the results in the table.

- [ ] **Step 1: Write the failing bats tests** in a staged root (`MASJID_ROOT`, as Plan 1):
  - `setup small renders hostapd, dnsmasq, nftables, avahi, sysctl`;
  - `hostapd has ap_isolate=1 and 2.4 GHz`;
  - `nftables rejects everything but DHCP, DNS, mDNS and HTTP on the hotspot interface` (grep the rendered ruleset; also run `nft -c -f` when `nft` exists, otherwise skip that check);
  - `forwarding is off`;
  - `setup large has no hostapd and uses eth0 as AP`;
  - `password set enables WPA2, empty password is open`;
  - `invalid network.json leaves the previous config in place`;
  - `apply restarts hostapd only when the file changed` (systemctl shim records calls);
  - `status never prints the password`;
  - `dry-run changes nothing`.
- [ ] **Step 2: Run** `npx --yes bats@1.11.0 devices/hub/test/net.bats`. Expected: FAIL.
- [ ] **Step 3: Implement `masjid-net`, the templates and the units.** Reuse `devices/hardware-test/lib.sh`'s `act`/`sys`/`die` pattern; copy it rather than sourcing across folders.
- [ ] **Step 4: Run** `npx --yes bats@1.11.0 devices/hub/test/net.bats devices/hub/test/install.bats`. Expected: PASS. Write `phones.md`. Commit.

### Task 10: Phone preview in the dashboard, end-to-end run, load test, docs

**Files:**
- Create: `apps/dashboard/src/app/preview/[mosqueId]/m/route.ts` (serves the phone `index.html` with the api-base meta set, like the TV preview), `.../m/assets/[file]/route.ts`, `.../m/quran/[...path]/route.ts`, `apps/dashboard/e2e/phone.spec.ts`
- Modify: the overview page ("Lihat halaman ponsel" link next to the TV preview), `devices/hardware-test/loadtest.mjs`, `apps/dashboard/README.md`, root `README.md`, `devices/hub/install.sh` (copies `apps/phone/dist` to `/opt/masjid/phone`)
- Test: `apps/dashboard/test/preview-phone.test.ts`, `devices/hardware-test/test/hardware-test.bats` (loadtest dry-run case)

**Interfaces:**
- Consumes: everything above. The preview uses the same CSP pattern as the TV preview (`lib/preview.ts`) and the same membership check.
- Produces:
  - `/preview/<id>/m` for members of that mosque only.
  - The e2e flow: an editor adds a recording and a class in the dashboard, it publishes, the e2e hub (port 8081) syncs, and `http://localhost:8081/m` shows the class under Kajian and plays the recording (`audio.currentTime > 0` after play).
  - `loadtest.mjs --profile phone`: each simulated phone loads `/m`, its assets, `/api/snapshot` (with ETag revalidation every 5 minutes) and one surah file. 30% stream a recording or recitation with range requests. The summary reports p95 latency and errors, as before.

- [ ] **Step 1: Write the failing tests:**
  - `preview-phone.test.ts`: `non-member gets 404`, `api base meta points to the preview`, `CSP header present`.
  - `phone.spec.ts`: the flow above, plus the 360 px screenshot `phone-preview.png` in `docs/plan-3-preview/`.
  - bats: `loadtest --profile phone --dry-run prints the plan`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement it.** Docs:
  - Root README: build order (core → web → quran fetch + data → screen → phone → hub-agent → dashboard).
  - Dashboard README: "See the phone page" (preview, and `localhost:8080/m` with `dev` or `dev:cloud`).
  - Hub install docs: `masjid-net setup small|large`, `masjid-quran-audio fetch`, the external access point requirements (2.4 GHz, client isolation on, bridge/AP mode, DHCP off on the AP), and the pointer to `docs/hardware-test/phones.md`.
- [ ] **Step 4: Run the full suites:**
  - root `corepack pnpm@9.15.0 test`;
  - `corepack pnpm@9.15.0 typecheck`;
  - `corepack pnpm@9.15.0 test:int`;
  - pgTAP after `db reset`;
  - `corepack pnpm@9.15.0 e2e`;
  - both bats files.

  Expected: all PASS.
- [ ] **Step 5: Commit.**
