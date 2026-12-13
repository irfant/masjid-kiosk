# Dashboard (`@masjid/dashboard`)

The mosque committee's web dashboard (Next.js 15 App Router, React 19, Tailwind CSS 4) and the
HTTP API the hubs call. Bahasa Indonesia first, English available (toggle stored in the `lang`
cookie). Sign-in and data go through Supabase; every page query runs as the signed-in user under
row-level security, so one mosque can never read another's data.

## Run it locally

Requires Node ≥ 22 and Docker through Colima. From the repository root:

```sh
colima start --cpu 2 --memory 4          # Docker for the Supabase stack
corepack pnpm@9.15.0 install
corepack pnpm@9.15.0 db:start            # Supabase on 54321 (API), 54322 (DB), 54323 (Studio), 54324 (Mailpit)
corepack pnpm@9.15.0 db:reset            # migrations + seed (dev accounts, two mosques)
corepack pnpm@9.15.0 dev:env             # writes apps/dashboard/.env.local from `supabase status` (prints names only)
corepack pnpm@9.15.0 seed:media          # optional: the five fixture photos for both mosques, then publishes both
node apps/screen/build.mjs               # the TV page, for the TV preview (Tampilan, Ringkasan)
corepack pnpm@9.15.0 --filter @masjid/phone build   # the phone page, for the phone preview
corepack pnpm@9.15.0 dev                 # http://localhost:3000
```

### Run a hub against the local stack

With the dashboard running on :3000, a real hub agent can pair with it and sync, using its own
gitignored data directory (`.dev-hub/` at the repository root; never `fixtures/`):

```sh
node apps/screen/build.mjs                                   # the TV page the hub serves
corepack pnpm@9.15.0 --filter @masjid/hub-agent dev:cloud    # http://localhost:8080/tv
```

1. Open http://localhost:8080/tv: with no content yet it shows a 6-character pairing code.
2. Sign in as an owner (e.g. `pengurus@masjid.test`), open **Layar → Pasang layar baru**, type the
   code and choose the screen the TV is in.
3. Within a few seconds the hub has its token (`.dev-hub/device.json`, mode 0600), downloads the
   published snapshot and media, and the TV shows that screen. `dev:cloud` polls the version
   file every 30 s and sends a heartbeat every minute (production: 300 s and 1800 s).

To pair again, stop the agent and delete `.dev-hub/`. The plain `dev` script (no cloud, the
fixture snapshot) is unchanged. A hub agent prunes only synced media (`<sha256>.<ext>` files and
their `.part`), so even a data directory with other files in it never loses them.

`.env.local` is gitignored and holds local keys only; `.env.example` lists every variable with
placeholders. The service-role key and S3 secrets are read only in `server-only` modules
(`src/lib/supabase/service.ts`, `src/lib/cloud.ts`).

## Dev accounts

Created by `supabase/seed.sql` on every `db:reset`, for the local stack only. They share one
password, which is written down in `supabase/README.md` (not repeated here).

| Email | Role |
|---|---|
| `admin@masjid.test` | platform admin: picks any mosque on the home page (role `admin`, owner-level rights) and sees "Admin Platform" |
| `pengurus@masjid.test` | owner of Masjid Al-Ikhlas |
| `editor@masjid.test` | editor of Masjid Al-Ikhlas |
| `lain@masjid.test` | owner of Masjid Nurul Huda (isolation checks) |

## Scripts

Run inside `apps/dashboard` with `corepack pnpm@9.15.0 <script>`, or from the root with
`--filter @masjid/dashboard`.

| Script | What it does |
|---|---|
| `dev` | `next dev` on port 3000 (also `corepack pnpm@9.15.0 dev` from the root) |
| `build` / `start` | production build and server |
| `test` | vitest unit and route tests (`test/`) |
| `e2e` | Playwright (`e2e/`); starts `next dev` itself. Needs the Supabase stack running (`db:status`), the seed loaded and `.env.local`. Root: `corepack pnpm@9.15.0 e2e`. First time: `npx playwright install chromium` |
| `typecheck` | `tsc` over `src`, `test` and `e2e` (includes the i18n key-set type test) |

`SAVE_PREVIEW=1 corepack pnpm@9.15.0 e2e` also writes the preview screenshots to
`docs/plan-2-preview/`. Take them from a clean seed with the seed media:
`db:reset`, then `seed:media`, then `SAVE_PREVIEW=1 … e2e`.

Playwright has two projects. `chromium` is the default headless Chromium, which cannot encode H.264,
so it only checks the "no phone version" fallback. `chrome-encode` runs `e2e/variant-encode.spec.ts`, the
real in-browser phone-variant encode, and **needs Google Chrome installed** (`channel: 'chrome'`); it fails,
not skips, when the browser cannot encode H.264. Run one project with
`corepack pnpm@9.15.0 --filter @masjid/dashboard exec playwright test --project=chrome-encode`
(`corepack pnpm@9.15.0 e2e` runs both).

The e2e run builds `apps/screen/dist` first, and `apps/phone/dist` when it is missing (`e2e/global-setup.ts`). `full-flow.spec.ts` and `phone.spec.ts` start a
real hub agent (`e2e/hub.ts`: `tsx apps/hub-agent/src/main.ts`, port 8081, serving both pages, a temporary data directory,
`MASJID_DEV_CLOCK=1`, `MASJID_CLOUD_URL=http://localhost:3000`), pairs it on the Layar page,
edits the sermon and checks the hub's `/api/snapshot` and `/tv`. The agent never syncs more
often than every 30 s, so the spec restarts it after the edit (a starting agent syncs at once).
Every spec removes what it created and republishes.

## Layout

- `src/middleware.ts`: refreshes the Supabase session cookie; sends signed-out visitors to `/login`.
  Not applied to `/api/device/*`.
- `src/lib/access.ts`:
  - `requireUser()`;
  - `requireMember(mosqueId)` → `{ user, role }`, where role is `owner`, `editor`, or `admin` for a platform admin without a membership row. It redirects to `/login`, or returns HTTP 403 via `forbidden()`, which renders `src/app/forbidden.tsx`;
  - `canManage(role)`, for owner-level UI rights;
  - `listMemberships()`, `listAccessibleMosques()` and `isPlatformAdmin()`;
  - `safeNext()`, which validates post-login return paths.
- `src/i18n/{id,en}.ts`: every UI string; `en.ts` is typed against `id.ts`'s keys. `getT(lang)` in
  `src/i18n/index.ts`, `getServerT()` in `src/i18n/server.ts`.
- `src/app/(app)/m/[mosqueId]/`: the mosque pages, one folder per section.
- `src/app/(app)/admin/`: Admin Platform (platform admins only; others get a 404).
- `src/app/preview/[mosqueId]/`: the TV preview (below).
- `src/app/api/device/**`: the device API (below).

## Device API

Thin POST JSON wrappers around `packages/cloud`'s handlers, Node runtime, responses `no-store`.

| Route | Auth | Limit (P2-R4) |
|---|---|---|
| `POST /api/device/pair/start` | none | 5 per minute per client IP |
| `POST /api/device/pair/status` | pairing secret in body | 60 per minute per client IP |
| `POST /api/device/sync` | `Authorization: Bearer <device token>` | 30 per minute per token (shared by sync, ack and heartbeat) and 120 per minute per IP |
| `POST /api/device/ack` | Bearer | as sync |
| `POST /api/device/heartbeat` | Bearer | as sync |

- Bodies over 16 KB get `413 {"error":"too_large"}`; malformed JSON `400 {"error":"invalid_request"}`.
- Over a limit: `429 {"error":"rate_limited"}` with `Retry-After`. Handler errors: `500 {"error":"internal"}`.
- A `token` field in the body is ignored; only the `Authorization` header counts.
- Without any client address (see below) all requests share one bucket per route with 10x the
  limit, and the server logs one warning.

### Client address (ruling P2-R5)

The per-IP limits key on one entry of `X-Forwarded-For`, counted **from the right**:
`TRUSTED_PROXY_HOPS` (default `1`, minimum `1`) is how many proxies in front of the dashboard
append to that header. Entry number `TRUSTED_PROXY_HOPS` from the right was written by the
outermost proxy you trust and is the real client. Everything to its left came from the client
and is ignored, so a forged header cannot choose its own bucket. `X-Real-IP` and other headers
are not read.

| Deployment | Header behaviour | `TRUSTED_PROXY_HOPS` |
|---|---|---|
| Local `next dev` / `next start`, no proxy | Next fills `X-Forwarded-For` with the socket address only when the request has none | `1` (but see the warning below) |
| nginx → Next, with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` | nginx appends `$remote_addr` to whatever the client sent | `1` |
| Cloudflare → nginx → Next | Cloudflare appends the visitor's address, nginx appends Cloudflare's | `2` |
| Cloudflare → Next (no nginx) | Cloudflare appends the visitor's address (it also sets `CF-Connecting-IP`, which this code does not read) | `1` |
| Vercel | Vercel overwrites `X-Forwarded-For` with the visitor's address | `1` |

Never expose `next start` directly to the internet. Next only fills the header when it is absent,
so a client could send its own `X-Forwarded-For` and pick a new bucket each time. Always put a
proxy in front that appends to the header (nginx `$proxy_add_x_forwarded_for`) or overwrites it.
Route handlers cannot read the socket address themselves.

**The limiter is in memory, per server process.** That is enough for one instance. Production
running several instances (or serverless) needs a shared limiter, e.g. Redis or a database
table (Plan 4). The pairing flood guard in the database stays in force either way
(`MAX_PENDING_PAIRINGS`, plus the failed-claim limit per mosque).

## Media storage

Uploaded photos and videos live at `masjid-private/media/<mosque id | platform>/<sha256>.<ext>`.
Each mosque can only ever get a signed upload URL for its own prefix, `complete` checks the size
and re-hashes the object (a mismatch deletes it), and a media row is unique per owner, sha256 and
extension. Hubs still see plain `<sha256>.<ext>` file names; the storage key is recorded per file
in `content_versions.published_media` at publish time. Versions published before this layout
(no `key`) fall back to the old `media/<sha256>.<ext>` key until the mosque publishes again;
local development objects at the old keys are simply re-uploaded.

Plan 4 notes:

- **Sweep orphaned uploads.** A file that was PUT but never completed (browser closed, tampered
  upload that was not completed, failed insert) stays in storage. Add a job that lists
  `media/<owner>/` objects older than a day that no `media` row of that owner references, and
  deletes them. Deleting a media row already removes its object when a publish succeeded.
- **R2 CORS.** The browser PUTs straight to the bucket: allow `PUT` with `content-type` and
  `content-length` from the dashboard origin.

## Screens, members and Admin Platform

- **Layar** (`/m/<id>/layar`): the mosque's screens (add, rename; the key comes from the name and
  never changes), "Pasang layar baru" (the 6-character code the hub shows, and the screen it
  serves) and the devices table: online (heartbeat within 45 minutes), content version against
  the published one, software version, and the clock state of the last heartbeat (trusted, "Belum
  terverifikasi", or "Jam belum disetel" in red, with what to do). "Cabut akses" asks first: the
  TV stops receiving updates and keeps its last content. Owners and platform admins
  (`canManage`) only; editors see the page read-only. The server actions check the role again.
- **Anggota** (`/m/<id>/anggota`): owners and platform admins only (editors do not see other
  members' email addresses). Invitations go through `supabase.auth.admin.inviteUserByEmail`
  (service role, server-only) with a redirect to `/auth/callback`. An address whose account is
  in use (email confirmed, or signed in before) is added directly; an account that exists but
  was never confirmed or used gets an invitation, so whoever owns the address must follow the
  link. Inviting a member who has **never signed in** again (the invitation expired or got
  lost) sends a fresh link (a new invitation, or a password-reset email when the account is
  already confirmed) and says so. Public sign-up is off (`enable_signup = false`): the only
  way in is an invitation. Roles change and members are removed through the user's own
  RLS client. The database keeps at least one owner per mosque (ruling P2-R3): its refusal
  (SQLSTATE 23514) reads "Masjid harus punya minimal satu pengurus utama."
- **Invitation and reset emails.** `supabase/templates/invite.html` and `recovery.html` (wired in
  `supabase/config.toml`) link to `<site>/auth/callback?token_hash=…&type=invite|recovery&next=/akun/sandi`;
  the callback verifies the token server-side and the person then sets a password on
  `/akun/sandi`. In production paste both templates into the project's Auth → Email Templates
  (Invite, Reset password), set the Site URL, and add `<site>/auth/callback` to the redirect
  allow list. `SITE_URL` is **required in production** (links in emails never come from the
  request's Host header); in development the request's host is used when it is unset.
- **Invites answer the same** whether or not the address already had an account (an account in
  use is added directly; Supabase Auth cannot send it a "you were added" email, which needs
  the platform's own mail sender, Plan 5). Membership is checked before anything is sent.
- **Expired links.** Invitation and reset links last 24 hours (`otp_expiry = 86400`). An expired
  or used link lands on `/login?error=link`, whose message points to "Lupa kata sandi?"
  (`/login/lupa`): an invitee who never set a password gets one that way too.
- **Sign-in limit.** Failed sign-ins are limited per client address (10 per 15 minutes, in
  memory like the device limits); after that the address gets "Terlalu banyak percobaan masuk
  yang gagal…" without anything being sent to Supabase Auth, whatever the email or password.
- **Passwords.** `/akun/sandi` (signed in; linked from the account area of the sidebar) sets or
  changes the password: at least 8 characters, typed twice, checked again on the server.
  "Lupa kata sandi?" on the login page (`/login/lupa`) asks Supabase Auth for a reset email and
  answers the same whether or not the address is registered. That includes Supabase's own
  per-account cooldown (a 429 that only existing accounts can hit) and the action's own limit of
  5 requests per client address per 15 minutes (in memory, like the device limits); both are only
  logged.
- **Admin Platform** (`/admin`): mosques (list, and "Daftarkan masjid baru": name, place,
  coordinates, WIB/WITA/WIT and the owner's email; the new mosque gets a `main` screen, the owner
  an invitation, and a first publish), platform quotes and news (add, edit, delete; every save
  republishes every mosque one after the other and names each mosque where it failed), and the
  themes with the publisher's contrast check (read-only: themes are files in `themes/` loaded by a
  migration).

## TV preview

`/preview/<mosque id>/tv?screen=<key>` serves the hub's own TV page (`apps/screen/dist`; build it
with `node apps/screen/build.mjs`, or set `MASJID_SCREEN_DIST`) with
`<meta name="masjid-api-base" content="/preview/<id>">`, so the same bundle reads:

| Path | What |
|---|---|
| `/preview/<id>/assets/<file>` | the bundle's script, styles and fonts |
| `/preview/<id>/api/snapshot` | `buildSnapshot` of the current rows, numbered with the published version (0 if never): saved content shows even before it is published; 422 with plain-language issues when it cannot be built |
| `/preview/<id>/api/version` | the published version (the page reloads its snapshot when it changes) |
| `/preview/<id>/api/time` | server now, clock `trusted`/`ntp` |
| `/preview/<id>/media/<sha256>.<ext>` | 302 to a 15-minute signed URL (this mosque's or a platform file only) |

Every route calls `requireMember` (signed out: login; not a member: 403) and answers
`Cache-Control: no-store` with a strict CSP (`default-src 'self'`, scripts, styles, fonts and
API calls from the dashboard only, photos and videos also from the storage origin of
`S3_ENDPOINT`, no inline script or style, `frame-ancestors 'self'`). `/preview/*` may be framed
by the dashboard itself (`X-Frame-Options: SAMEORIGIN`); every other page stays `DENY`. The
Tampilan and Ringkasan pages embed it in a 16:9 frame.

## See the phone page

Two ways, both showing the page worshippers open on the mosque hotspot (`apps/phone`; build it with `corepack pnpm@9.15.0 --filter @masjid/phone build`):

- **The dashboard's preview.** The overview's "Lihat halaman ponsel" link opens `/preview/<mosque id>/m/` (members of that mosque and platform admins only; `MASJID_PHONE_DIST` overrides the build folder). It is built from the saved content like the TV preview, so what you saved shows before it is published. It uses the same routes as the TV preview for `/api/snapshot`, `/api/time` and `/media/<file>` (recordings included), adds `/preview/<id>/m/assets/<file>` and `/preview/<id>/m/quran/index.json` and `.../surah/NNN.json` (the build's Quran data, when it was built), and answers `{"reciter": null}` for `/api/quran-audio`, so the reader shows no play buttons: recitation audio lives on the hub. `/preview/<id>/m` redirects to `/m/`, because the page's relative asset paths need the slash (`skipTrailingSlashRedirect` in `next.config.ts`). The same strict CSP as the TV preview applies, plus audio and video from the storage origin.
- **A hub against the local stack.** With `dev` or `dev:cloud` from "Run a hub against the local stack" the hub agent serves the page itself at http://localhost:8080/m/ (`MASJID_PHONE_DIR=../phone/dist`; recitation is read from `.dev-hub/quran-audio`; download it from the repo root with `corepack pnpm@9.15.0 --filter @masjid/hub-agent exec tsx src/quran-audio.ts fetch --dir ../../.dev-hub/quran-audio`, add `--surahs 1,112-114` to try a few surahs first. The reader shows play buttons only once all 6,236 files are there, so a partial download changes nothing on the page). This is the real thing: the hub's `/api/snapshot` with its ETag, `/media/*` with range requests, the phone count.

The end-to-end test `e2e/phone.spec.ts` covers both: the preview for members only, and a recording and a class added in the dashboard reaching a real hub on port 8081, whose `/m/` lists the class under Kajian and plays the recording. `global-setup.ts` builds the phone page when `apps/phone/dist` is missing (rebuild it yourself after changing `apps/phone`).

## Nightly republish

`POST /api/cron/republish` with header `x-cron-secret: $CRON_SECRET` publishes every mosque, one at
a time, and answers `{ ok, results: [{ mosqueId, name, ok, version | issues }] }` (401 without the
right secret; the comparison is constant-time and neither value is ever logged). It makes
content whose time has passed (last week's sermon, ended announcements and events) leave the
screens even when nobody edits anything. `CRON_SECRET` is 32 random bytes in hex (`dev:env`
generates one locally); with it unset or shorter than 32 characters every call is refused.

Schedule it daily at **00:05 WIB = 17:05 UTC** (the day before):

- **Vercel**: Vercel Cron can only send `GET` with `Authorization: Bearer …`, which this route
  does not accept; trigger it from one of the schedulers below instead.
- **Cloudflare Workers cron trigger** (`crons = ["5 17 * * *"]`):
  `fetch('https://<dashboard>/api/cron/republish', { method: 'POST', headers: { 'x-cron-secret': env.CRON_SECRET } })`.
- **systemd timer** on any server:

  ```ini
  # /etc/systemd/system/masjid-republish.service
  # /etc/masjid/cron-header holds one line "x-cron-secret: <secret>" (owner root, mode 0600);
  # reading it from a file keeps the secret out of the process list.
  [Service]
  Type=oneshot
  ExecStart=/usr/bin/curl -fsS -X POST -H @/etc/masjid/cron-header https://<dashboard>/api/cron/republish

  # /etc/systemd/system/masjid-republish.timer
  [Timer]
  OnCalendar=*-*-* 00:05:00 Asia/Jakarta
  Persistent=true
  [Install]
  WantedBy=timers.target
  ```

The middleware does not run on `/api/cron/*` (no session there).

## Lists

Content pages and Admin Platform's news and quotes list the newest 100 rows; "Tampilkan lebih
banyak" (`?n=`) shows up to 500. Admin Platform → Masjid is paged by name (`?hal=`, 100 per
page). The database answers at most 1,000 rows per query (`max_rows` in `supabase/config.toml`,
the same on hosted projects), so no list and no publish ever reads a table whole: the publisher
reads only what can be on a screen now, and the nightly republish pages through the mosques.

## Production / Plan 4 notes

Settings of the hosted Supabase project that `supabase/config.toml` sets only locally:

- **Sign-up off.** Authentication → Sign In / Providers → "Allow new users to sign up": off.
  Invitations from the dashboard still work (admin API). With it on, anyone holding the public
  anon key could register an owner's address before the platform team invites it.
- **Link lifetime.** Authentication → Email → "Email OTP Expiration": 86400 s (24 hours), so an
  invitation opened the next morning still works.
- **Custom SMTP.** The built-in mailer of a hosted project sends only a few emails per hour and
  is meant for testing: set a custom SMTP server (Authentication → Emails → SMTP Settings)
  before inviting real committees, or invitations and reset emails stop arriving.
- **Supabase's per-IP auth limits see this server.** Sign-in and password resets go from the
  dashboard server to Supabase Auth, so its per-IP limits (`sign_in_sign_ups`, `email_sent`,
  …) count every user as one address. The dashboard's own per-address limits (sign-in failures,
  resets) stop one stranger from using them up; with several instances they need a shared store
  (see "Client address"). Raise the project's limits to match the number of committees.
- **Site URL and templates**: see "Invitation and reset emails" above.

Object storage:

- **`S3_PUBLIC_BASE_URL`** is the public bucket's base URL, bucket included. On R2 that is the
  bucket's `https://pub-<id>.r2.dev` URL or a custom domain, which has no bucket segment; hubs
  read `<S3_PUBLIC_BASE_URL>/v/<public key>.json`. Every sync and heartbeat answer carries the
  current URL and hubs save it, so a later domain move reaches them; a hub whose version file
  fails 3 times in a row asks `/api/device/sync` directly.

Later plans:

- **News windows on the TV (M3).** News `publish_from`/`publish_until` are applied only when a
  snapshot is built (and nightly), so scheduled news can appear up to a day late and ended news
  stays on an offline hub. Carry `from`/`until` for news in the core snapshot and let the
  screen hide them, as it does for announcements (Plan 3/4).
- **Audit pairing and revocation (M5).** `pairings`/`devices` are not in `audit_log`; record who
  paired and who revoked a device (`pairing_claim_attempts` holds only failures).
- **Software version (M6).** Set `MASJID_SOFTWARE_VERSION` in the hub's systemd unit (the image
  build writes it), or the Layar page shows 0.0.0 for every hub.
- **Hotspot (M7, Plan 3).** When the hub serves the worshippers' Wi-Fi hotspot, keep
  `/api/pairing` (and the rest of the hub's API) off the hotspot side.
- **Database restores (M8).** A hub ignores versions at or below the one it shows. After a
  restore that lowers `content_versions`, hubs would never update: add an epoch to the version
  file (and the sync answer) and let a hub accept a lower version from a new epoch.

## Seed media (local)

`corepack pnpm@9.15.0 seed:media` (`scripts/seed-media.mjs`, run with `tsx`) uploads
`fixtures/media/*.jpg` for both seeded mosques under their own keys
(`media/<mosque id>/<sha256>.jpg`), creates the media rows with the names and credits of
`fixtures/sample-snapshot.json`, and publishes both. It runs again safely, and refuses a
Supabase URL that is not local. `media.spec.ts` empties Al-Ikhlas's library for its own tests
and runs it again at the end when the photos were there before.
