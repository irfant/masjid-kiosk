# Masjid Kiosk

**A free, open-source information system for mosques in Indonesia.** One small Raspberry Pi in the mosque drives the TV in the prayer hall and serves a page worshippers open on their phones over the mosque's own Wi-Fi. A web dashboard lets the committee (*pengurus*) update what both show. It keeps working when the internet is down.

[Bahasa Indonesia](README.id.md) · [Design](docs/specs/2026-11-22-masjid-kiosk-design.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

[![CI](https://github.com/irfant/masjid-kiosk/actions/workflows/ci.yml/badge.svg)](https://github.com/irfant/masjid-kiosk/actions/workflows/ci.yml)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue.svg)](LICENSE)
[![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](docs/LICENSE.md)

| Prayer-hall TV | Worshipper's phone | Committee dashboard |
|---|---|---|
| ![The TV page: next prayer countdown, the day's times, sermon, announcements, photos](docs/plan-2-preview/hub-tv.png) | ![The phone page: next prayer, the day's times, Quran, classes, recordings](docs/plan-3-preview/phone-home-320.png) | ![The dashboard overview](docs/plan-2-preview/dashboard-overview.png) |

## Why

Most mosques announce prayer times, the Friday sermon, classes and notices on paper or by word of mouth. Commercial screens cost money every month and often carry ads. Masjid Kiosk is meant to stay **free for every mosque, with no ads in the prayer hall**. It runs on cheap hardware the committee can replace themselves, and it keeps working without internet.

## What it does

- **Prayer times you can trust.** Times follow the Kemenag (Ministry of Religious Affairs) method and safety margins (*ihtiyat*), with iqamah countdowns and Hijri dates. The hub never shows prayer times from a clock it can't trust; it says so instead.
- **Prayer-hall TV.** Shows the next prayer, the day's schedule, the Friday sermon, announcements, the mosque's agenda, a daily hadith or quote, photos and short videos, in one of several themes. It goes quiet during prayer.
- **Phone page on the mosque's Wi-Fi.** Worshippers join the hotspot and the page opens by itself. It has prayer times, the full Quran with Indonesian and English translation and verse-by-verse recitation, the class schedule and sermon recordings. Phones can't reach the internet or each other through it.
- **Committee dashboard.** Owners and editors update schedules, announcements, sermons, classes, photos, videos and recordings from any browser, in Indonesian or English. Changes reach the hub at its next sync, every 5 minutes by default. Videos get a smaller copy for phones automatically.
- **Offline first.** The hub keeps the last published content and runs fully without internet. The cloud is only used to edit and sync.
- **Multi-mosque.** One dashboard serves many mosques, each kept separate by row-level security.

## How it fits together

```mermaid
flowchart LR
  subgraph Cloud
    D[Dashboard<br/>Next.js] --- S[(Supabase<br/>Postgres + Auth)]
    D --- R[(Object storage<br/>R2 / S3)]
  end
  subgraph Mosque
    H[Hub<br/>Raspberry Pi 4] -->|HDMI| TV[Prayer-hall TV]
    H -->|own Wi-Fi hotspot| P[Worshippers' phones]
    Z[Pi Zero 2 W players] -->|HDMI| TV2[Extra TVs]
    Z -.-> H
  end
  D <-->|sync + heartbeat over HTTPS| H
```

## Project status

Early, and not yet deployed in a mosque. Everything below is built and tested on development machines:

| Part | Status |
|---|---|
| Offline hub core: prayer times, TV page, clock trust | done |
| Cloud dashboard, multi-mosque accounts, pairing and sync | done |
| Phone page, Quran reader, recordings, mosque Wi-Fi hotspot | done |
| 7-day test on real hardware and real phones | to do: [`docs/hardware-test`](docs/hardware-test) |
| Extra screen players, fleet updates, production hosting | planned: [Roadmap](ROADMAP.md) |
| Sponsors, donations (QRIS), onboarding | planned |

Before the Quran recitation and translations go to real mosques, their usage permissions still need to be confirmed (see [CREDITS.md](CREDITS.md)).

## Hardware

| Item | Role |
|---|---|
| Raspberry Pi 4, 1 GB, with case, power supply, 32 GB card | the hub: TV, phone page, hotspot, sync |
| Raspberry Pi Zero 2 W (optional) | an extra screen, for example the women's hall |
| Any TV with HDMI | display |
| An access point (optional) | for mosques with more than about 20 phones at once |

## Developer guide

### Where things are

| Path | What | README |
|---|---|---|
| `packages/core` | prayer times, Hijri date, snapshot schema, themes (shared by everything) | — |
| `packages/cloud` | snapshot builder, publisher, device API, object store (server side) | — |
| `apps/dashboard` | the committee's dashboard (Next.js) and the device API routes | [`apps/dashboard/README.md`](apps/dashboard/README.md) |
| `apps/hub-agent` | the hub's local server: serves the TV page, pairs with and syncs from the cloud | (scripts in `apps/hub-agent/package.json`; see "Run a hub against the local stack" in the dashboard README) |
| `packages/web` | what the TV page and the phone page share: API base, themes, fonts | — |
| `packages/quran` | the Quran text and translations (downloaded, pinned by checksum) and the data the phone reader loads | — |
| `apps/screen` | the TV page (served by the hub and by the dashboard's TV preview) | — |
| `apps/phone` | the phone page worshippers open on the mosque hotspot, `/m/` (served by the hub and by the dashboard's phone preview) | [Phone hotspot](#phone-hotspot) |
| `devices/hub` | the hub's install script and systemd units; `net/` is the phone hotspot (`masjid-net`) | [Phone hotspot](#phone-hotspot) |
| `supabase` | database migrations, RLS, seed, pgTAP tests, local auth settings | [`supabase/README.md`](supabase/README.md) |
| `docs` | design spec, plans, hardware test results | — |

### Build order

Each step needs the ones before it:

1. `packages/core`, `packages/web` and `packages/cloud` have no build step: the apps use their TypeScript sources directly.
2. `corepack pnpm@9.15.0 --filter @masjid/quran run fetch`, then `run build:data`: downloads the pinned Quran text and translations once, then writes the data the phone reader loads.
3. `node apps/screen/build.mjs`: the TV page.
4. `corepack pnpm@9.15.0 --filter @masjid/phone build`: the phone page (`apps/phone/dist`, with the Quran data from step 2 when it exists).
5. `corepack pnpm@9.15.0 --filter @masjid/hub-agent build`: the hub agent (`apps/hub-agent/dist`).
6. `apps/dashboard`: `corepack pnpm@9.15.0 dev` (it serves the TV and phone previews from the `dist` folders above).

`devices/hub/install.sh` copies the three `dist` folders (hub agent, TV page, phone page) onto a hub.

### From a clean clone

Node ≥ 22, pnpm through corepack, Docker through Colima:

```sh
colima start --cpu 2 --memory 4
corepack pnpm@9.15.0 install
corepack pnpm@9.15.0 db:start          # local Supabase (API 54321, DB 54322, Studio 54323, Mailpit 54324)
corepack pnpm@9.15.0 db:reset          # migrations + seed (dev accounts, two mosques)
corepack pnpm@9.15.0 dev:env           # apps/dashboard/.env.local from `supabase status`
corepack pnpm@9.15.0 seed:media        # optional: fixture photos for both mosques, then publish
corepack pnpm@9.15.0 --filter @masjid/quran run fetch        # once: downloads the Quran text and translations (pinned, not in the repo)
corepack pnpm@9.15.0 --filter @masjid/quran run build:data   # builds the phone page's Quran data from them
node apps/screen/build.mjs             # the TV page
corepack pnpm@9.15.0 --filter @masjid/phone build   # the phone page
corepack pnpm@9.15.0 dev               # dashboard on http://localhost:3000
corepack pnpm@9.15.0 --filter @masjid/hub-agent dev:cloud   # optional: a hub on :8080 paired with it
```

The dev accounts and their password are in `supabase/README.md`. Without the cloud, the hub runs
on its own with the fixture snapshot: `corepack pnpm@9.15.0 --filter @masjid/hub-agent dev`.

### Phone hotspot

Phones join the hub's own Wi-Fi network and open `http://10.80.0.1/m/` (the page: prayer times, Quran with recitation, classes, recordings, photos, videos). Nothing on the hotspot reaches the internet. `devices/hub/install.sh` installs the hotspot packages and `masjid-net`, copies the phone page to `/opt/masjid/phone` (the agent reads it from `MASJID_PHONE_DIR`, set in `masjid-agent.service`) but leaves the hotspot off. Turn it on on the hub:

```sh
sudo masjid-net setup small                 # the hub's own Wi-Fi (wlan0); uplink is eth0, or wlan1 if a USB adapter is fitted
sudo masjid-net setup large                 # external access point on eth0 (2.4 GHz, client isolation); uplink wlan0
sudo masjid-net setup small --channel 11    # 2.4 GHz channel 1, 6 (default) or 11
sudo masjid-net setup small --allow-ssh-uplink   # also allow SSH from the uplink side
sudo masjid-net status                      # mode, interfaces, SSID, hostapd and dnsmasq state (never the password)
```

The hub is `10.80.0.1` (also `masjid.local`) on the hotspot, phones get an address by DHCP and no default route, every name resolves to the hub so the sign-in sheet opens `http://10.80.0.1/m/`, and the firewall lets phones reach only DHCP, DNS, mDNS and port 80. The SSID and password come from the dashboard: the hub agent writes `/var/lib/masjid/network.json`, and `masjid-net.path` runs `masjid-net apply` (as root, re-validating the file; a bad file keeps the last good config). After setup the hub publishes `masjid.local` on the hotspot side only. Until a name is set the hotspot is the open network "Masjid".

**Quran recitation.** The text is in the page; the per-ayah audio is downloaded once, with internet, onto the hub, then played from there: `sudo masjid-quran-audio fetch` (resumable, so run it again after an interruption; `--surahs 1,112-114` downloads only some). The hub offers recitation once it holds all 6,236 ayah files; until then the reader works and its play buttons are hidden.

**Large mosques: an external access point (`masjid-net setup large`).** The hub's built-in Wi-Fi takes about 20 phones (`max_num_sta=20`). Beyond that, put an access point on the hub's Ethernet port (`eth0`):

- 2.4 GHz only (the hub's hotspot band; channel 1, 6 or 11)
- client isolation **on** (so phones cannot see each other)
- bridge / AP mode with the **DHCP server off**: the hub is the only DHCP server, and the access point must not route or hand out addresses
- the same SSID and password as the dashboard sets, entered on the access point by hand

In `large` mode the hub's uplink to the internet is `wlan0` (set up as usual with Raspberry Pi Imager or `nmcli`).

**Check it with real phones**, and check capacity with `devices/hardware-test/loadtest.mjs --profile phone --hub http://10.80.0.1` (100 simulated phones, 30% streaming audio, p95 under 500 ms and no errors; `--dry-run` prints the plan). The field checklist and result table: [`docs/hardware-test/phones.md`](docs/hardware-test/phones.md). Tests: `npx --yes bats@1.11.0 devices/hub/test devices/hardware-test/test`.

### Tests

| Command | What |
|---|---|
| `corepack pnpm@9.15.0 test` | unit and route tests of every package (vitest) |
| `corepack pnpm@9.15.0 typecheck` | `tsc` in every package |
| `corepack pnpm@9.15.0 test:int` | `packages/cloud` against the local stack (needs `dev:env`) |
| `corepack pnpm@9.15.0 db:test` | pgTAP tests of the database |
| `corepack pnpm@9.15.0 e2e` | the dashboard's Playwright tests, including a real hub agent |

## Contributing

Contributions are welcome, in code, translation, testing in a real mosque, or documentation. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, follow [SECURITY.md](SECURITY.md) and don't open a public issue.

## Licence

- **Code:** [GNU Affero General Public License v3.0](LICENSE). If you run a modified version for others, for example a hosted dashboard, you must offer them its source. The phone page links to the source for this reason.
- **Documentation** (`docs/`): [CC BY-SA 4.0](docs/LICENSE.md).
- **Third-party material** (fonts, photos, Quran text and translations, recitation audio, Kemenag data) keeps its own licence: see [CREDITS.md](CREDITS.md).
