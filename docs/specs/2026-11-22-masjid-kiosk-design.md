# Masjid Kiosk: design

Date: 22 November 2026
Status: draft for approval
Visual direction (approved): Langit Nusantara, see [`docs/design/langit-nusantara.html`](../design/langit-nusantara.html)
Earlier explorations: [`docs/design/mosque-screen-directions.html`](../design/mosque-screen-directions.html)

## 1. Intent

A platform that gives many mosques a digital information screen and a local phone page for worshippers. It works like Masjidbox or Muslim Pro, but for the people who are physically at the mosque.

Each mosque gets one **hub**: a small Raspberry Pi plugged into the main TV in the prayer hall.
- The hub stores all content, runs a local Wi-Fi network and serves a page to worshippers' phones. That page has the same information plus the Quran, sermon audio and the class schedule, with nothing to install.
- **Extra TVs** (a women's hall, an entrance) get a very cheap **screen player** that shows the hub's screen over the local Wi-Fi.
- Mosque staff manage everything from an online dashboard, and the hub works fully offline between syncs.

**Why:** to connect worshippers with their mosque and the community around it. Information has to reach people inside the mosque even when the internet is weak or missing, and many mosques must be manageable remotely by their own committees.

**First market:** Indonesia. Screens and phone pages support Bahasa Indonesia and English.

**Open source and always free.**
- The software is an open-source project, and mosques will never be charged.
- Running costs and hardware are covered by grants, donors and sponsors.
- **Code licence (call made in review):** AGPL-3.0. Anyone may use, change and self-host it, but someone who runs a modified version as a hosted service must publish their changes, so improvements flow back to all mosques.
- **Documentation licence:** CC BY-SA 4.0.

**Scale:** 100 mosques in year one, planned to grow to 250, 500 and 1,000 (costs in §11).

## 2. Goals

1. **TV screen** shows:
   - prayer times with iqamah times and a countdown to the next adhan or iqamah;
   - Friday sermon (khutbah) details;
   - a rotating Quran verse and hadith;
   - announcements, the mosque agenda (events and weekly classes, or kajian), a slideshow of mosque photos, short video clips and an Islamic news ticker;
   - a calm "congregational prayer in progress, please silence your phone" screen during prayer.
2. **Phone page**, served by the Pi over the mosque's local Wi-Fi with no app install, shows:
   - the same information as the TV;
   - a Quran reader (Arabic text with Indonesian and English translation);
   - audio (sermon recordings, class recordings, recitation), the class schedule, the agenda and videos.
3. **Offline first.** The device keeps working indefinitely without internet and syncs whenever a connection is available.
4. **Many mosques.** Each mosque has its own login and several managers. Each mosque sees only its own screens and content. A platform team manages shared content and themes.
5. **Two levels of content:**
   - **Platform content**, shared by every mosque: the verse and hadith library, Islamic news, world mosque photos, themes, Quran text and translations, recitation audio. Mosques can hide individual platform items.
   - **Mosque content**, owned by each mosque.
6. **Themes are data.** Colours, fonts, corner radius and background pattern live in a theme file. The layout and content code never change when a theme is added or swapped. Themes can be scheduled (for example Ramadan).
7. **Bilingual** Indonesian and English throughout the TV, the phone page and the dashboard.

## 3. Non-goals for the first version

- Native iOS or Android app, app store publishing and push notifications.
- Handling money. The platform never receives, holds or processes donations. A mosque can show its own QRIS code (§7.9), and the money goes straight to the mosque's account.
- Livestreaming.
- Worshipper accounts or logins.
- Internet access through the mosque hotspot.
- Qibla finder. It needs phone sensors, which a captive-portal page can't reliably use.
- Detailed analytics. Device online/offline status and an anonymous count of phones connected are enough.

## 4. Anti-goals (failure even if it technically works)

- **Wrong prayer times.** This is the worst possible failure, and the case most likely to cause it is a power cut with no internet. The device must never show times it cannot trust.
- A blank screen, error page or loading spinner on the TV when offline or when a sync fails.
- The hotspot becoming a way to reach the internet, other worshippers' phones, or the device's admin functions.
- Collecting personal data about worshippers.
- Anything moving or flashing on screen during prayer.
- Content with unclear rights: Quran translations, recitation audio, photos, or copied news articles.
- Sponsor content next to the Quran, during prayer, or in a way that makes the screen feel like a billboard.

## 5. Constraints

- **Hardware: the lowest-cost devices that can do the job** (decided 22 November 2026, see §6.1):
  - **Hub:** Raspberry Pi 4, 1 GB (US$35), one per mosque.
    - **Alternative:** Pi 5, 1 GB (US$45), which is faster and has a built-in clock connector.
    - **Fallback if 1 GB proves too small in testing:** Pi 5, 2 GB.
  - **Screen player:** Raspberry Pi Zero 2 W (US$15), one per extra TV.
  - **Why not the 2 GB and larger models:** their prices rose three times in 2026 because of memory shortages, while the 1 GB models and the Zero 2 W kept their prices.
- **Memory budget:**
  - Hub: 1 GB for the OS, kiosk-agent, the screen renderer and the hotspot.
  - Player: 512 MB for the OS and the renderer only.
  - Both use a lightweight browser engine (§7.1), so this must be proven on real hardware before bulk purchase (§12, step 0).
- **Real-time clock (RTC):** required on the hub.
  - On a Pi 4: a DS3231 module on the I²C pins (about US$3). Use a module without a charging circuit, or remove its charging diode when fitting a non-rechargeable CR2032, because some cheap modules try to charge it.
  - On a Pi 5: the official RTC battery.
  - Players have no clock of their own and take the time from the hub.
- **Storage:**
  - Hub: 32 GB high-endurance microSD card. Media older than 52 weeks is removed from the hub but stays in the cloud.
  - Player: 16 GB microSD card.
- **Up to 100 phones at once:**
  - Above about 15 phones, the Pi's built-in Wi-Fi is not enough. Use an external ceiling access point connected to the hub by Ethernet; the hub then only serves pages.
  - The built-in Wi-Fi hotspot is the fallback for small mosques.
- **Connectivity** is unreliable: Ethernet, the mosque's Wi-Fi, or a phone hotspot, any of which may drop. Downloads must resume where they stopped.
- **Performance:** the TV page runs in a lightweight browser on a low-memory device, so no blur effects, minimal animation and no heavy JavaScript frameworks on the TV page.
- **TV:** 1080p, read from 3 to 10 metres. Prayer times at least 52 px and the countdown 100 px on a 1920 × 1080 screen.
- **Text:** Arabic is right-to-left and must render with diacritics (harakat).
- **Hosting budget:** Supabase Pro at about US$25 a month, plus Cloudflare R2 for media (no download fees). The design must stay under about US$100 a month at 1,000 mosques (§11).
- **Rights:**
  - Quran Arabic text from Tanzil, with attribution and unmodified.
  - Translations and recitation audio may be under non-commercial licences, which fits a free platform. Sponsor slots must stay out of the Quran reader and the verse tile, so the Quran content is never presented alongside paid placements (§7.9).
  - Photos must be CC0, CC BY or CC BY-SA, with the credit shown on screen.
  - News items are short and written by the platform team, never copied articles.

## 6. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | **Supabase** (Postgres, Auth, row-level security, Edge Functions) **plus Cloudflare R2** for media | Fastest to build. Logins, invites and per-mosque data isolation come built in. About US$25 a month. Some dependence on Supabase, which can be self-hosted later. | **Chosen** |
| B | Own VPS running Node.js and Postgres, plus R2 | Full control, about US$10–20 a month. We would build and maintain auth, roles, email, backups and security patches ourselves. | Not chosen |
| — | Off-the-shelf signage (Xibo, Anthias/Screenly) | Weak or no Raspberry Pi support for multiple mosques, and no phone page, Quran or offline prayer times. Working around them would cost more than building. | Dropped |

### 6.1 Hardware approaches considered

| Option | Price (device) | Trade-off | Decision |
|---|---|---|---|
| **Hub (Pi 4 1 GB) + screen players (Pi Zero 2 W)** | $35 + $15 per extra TV | Cheapest reliable setup: about US$140 per mosque. Only one device per mosque syncs and is managed. 1 GB must be proven in testing. | **Chosen** |
| One Raspberry Pi 5 4 GB per screen | $85 per screen | Plenty of headroom, but about US$300 per mosque. The price has risen three times in 2026. | Replaced |
| Arduino or ESP32 | $5–15 | No HDMI output, a few KB to 0.5 MB of memory, no browser, and Wi-Fi for about 10 phones at most. Suitable only for LED running-text prayer clocks. | Not possible |
| Cheap Android TV boxes | Rp 300–550 rb | Uncertified boxes often ship with BADBOX malware (FBI warning, June 2025). Varied hardware, and a separate Android app would be needed. | Rejected |
| Other single-board computers (Orange Pi, Radxa) | $15–35 | Cheaper on paper, but community-maintained software and uncertain long-term supply make a fleet harder to support. | Rejected for the fleet; allowed for self-builders (§7.7) |
| Old IndiHome set-top boxes with Armbian | ~Rp 150–300 rb used | Outdated software, memory that varies by unit, and unclear ownership because many were leased. | Rejected |
| New Intel N100 mini PC | ~$200+ | Easy to work with, but memory prices have pushed it above the Pi. | Rejected |
| Used office mini PC or thin client | ~Rp 1.5–2.5 jt | Works well, but uses more power and often lacks Wi-Fi. | Allowed as a hub for donated hardware, later |

## 7. Architecture

```
                 ┌───────────────────────────── Cloud ─────────────────────────────┐
 Mosque staff →  │ Dashboard web app ──► Supabase: Postgres + Auth + RLS            │
 Platform team → │ (Next.js)              Edge Functions: device-sync, uploads, OTA │
                 │                        Cloudflare R2: photos, audio, video,      │
                 │                        theme files, device software bundles      │
                 └───────────────▲──────────────────────────────────────────────────┘
                                 │ HTTPS, hub pulls (device token), only when online
 ┌─────────────────────── Hub: Raspberry Pi 4 1 GB (one per mosque) ──────────────────┐
 │ kiosk-agent (Node.js / TypeScript, systemd)                                        │
 │   • sync worker ─► SQLite content snapshot + media cache on disk                   │
 │   • prayer-time engine (adhan-js, local coordinates and settings)                  │
 │   • HTTP server: /tv page, /m phone page, JSON API, media with range requests      │
 │   • captive-portal responses, time service for players, health, software updates   │
 │ Lightweight kiosk browser ─► http://localhost/tv?screen=main ─► HDMI ─► main TV    │
 │ Wi-Fi AP (hostapd) or external access point on eth0                                │
 └──────────────┬───────────────────────────────────────────────┬────────────────────┘
                │ local Wi-Fi                                   │ local Wi-Fi
   ┌────────────▼──────────────┐                    ┌───────────▼────────────┐
   │ Screen player (Pi Zero 2 W)│  … one per extra TV │ Worshippers' phones    │
   │ kiosk browser ─► hub /tv   │                    │ ─► hub /m (no install)  │
   │ ?screen=women ─► HDMI ─► TV│                    └────────────────────────┘
   └────────────────────────────┘
```

### 7.1 Device software

- **OS:** Raspberry Pi OS Lite, 64-bit, on both hub and player. Only security updates are installed automatically.
- **Screen renderer:** a lightweight embedded browser engine, with WPE WebKit (Cog) as the first choice because it is designed for low-memory devices with hardware video decoding. Chromium is the fallback on the hub if WPE falls short.
  - The renderer restarts automatically if it crashes.
  - It also restarts every night at 01:00, unless a quiet period is running, to clear slow memory growth.
  - zram (compressed memory) is enabled.
  - A hardware watchdog reboots a hung device.
- **kiosk-agent (hub only):** one TypeScript service under systemd that does everything listed in the diagram above. Its memory target is under 150 MB.
- **player-agent (screen players):** a tiny service that finds the hub on the local network, opens its screen URL, reports the player's health through the hub, and applies software updates fetched from the hub.
- **Local data:**
  - SQLite holds the last complete content snapshot. A new snapshot replaces the old one only after all of its media has downloaded and passed checksum verification, so the TV always shows a complete, consistent set.
  - Media is stored by content hash.
- **One page bundle for both the TV and the phone.** It is built from the Langit Nusantara layout with plain HTML, CSS and light JavaScript, with no SPA framework on the TV.
- **Rendering rules:**
  - The TV page reads everything from the local API.
  - Tiles with no content fold away rather than sitting empty.
  - Text sizes follow the approved mockup.

### 7.2 Prayer times and clock

- Prayer times are calculated on the device with adhan-js from the mosque's coordinates and calculation method.
  - The default for Indonesia is Kemenag: Fajr at 20°, Isha at 18°, with ihtiyat (a safety margin): +2 minutes for Subuh, Ashar and Isya, +3 for Dzuhur and Maghrib, and seconds rounded up. In testing this matched Kemenag's published times within 1 minute in five cities across WIB, WITA and WIT, and was never earlier for Dzuhur, Ashar, Maghrib or Isya. Terbit (sunrise) is shown 3 minutes early, truncated to the minute, so it is never later than Kemenag's (within 1 minute in the same checks). A manager's per-prayer adjustment replaces the default margin for that prayer rather than adding to it. Imsak is shown as Fajr minus 10 minutes during Ramadan.
  - Managers can set per-prayer minute adjustments, or upload a fixed timetable that overrides the calculation for given dates.
- **Iqamah** is set per prayer, either as minutes after adhan or as a fixed time, with optional day-of-week rules. Jumu'ah has its own time.
- **Quiet periods** *(call made in review)*: during a quiet period the TV shows the calm prayer screen. Each one has a start trigger and a length:
  - daily prayers start at iqamah and last 8 minutes by default;
  - Jumu'ah starts when the khatib begins (the configured Jumu'ah time) and lasts 40 minutes by default;
  - Tarawih starts at Isha iqamah during Ramadan and lasts 75 minutes by default;
  - Eid prayers and other one-off prayers are added as dated special prayers with their own time and length.

  Managers can change any length.
- **Hijri date:** Umm al-Qura calendar, with a manual ±1 day adjustment per mosque so it can follow Indonesia's isbat announcement.
- **Clock trust** *(call made in review)*: the Pi uses network time (NTP) when online and the battery-backed RTC otherwise. The device saves a "last known good time" to disk every minute.
  - **Trusted:** the time came from NTP, or the RTC reads a time no earlier than the last known good time and the RTC reports a valid battery.
  - **Not trusted:** the RTC is missing, reports a bad battery, or reads a time earlier than the last known good time. The TV then shows "Jam belum disetel / Clock not set" instead of prayer times, and opens the local setup mode (§7.5) so someone on site can set the time from a phone. This is the safeguard for anti-goal 1.
  - **Ageing:** after 30 days without NTP the TV keeps showing times but adds a small "Jam belum diverifikasi" badge. The setup mode lets someone confirm the time against their phone, which resets the 30 days. This keeps offline mosques working while making drift visible.
  - Clock drift above 2 minutes against NTP is reported to the dashboard.
  - **Screen players** take the time from the hub's time service every few minutes. If a player has not heard from the hub since it last powered on, it shows "Menghubungkan ke hub… / Connecting to hub" instead of prayer times. If it loses the hub after getting the time, it keeps counting from the last time it received and keeps showing times for up to 24 hours.

### 7.3 Local Wi-Fi and phone page

- **Supported network setups** *(call made in review)*. The hub has one Ethernet port and one Wi-Fi radio. A USB Wi-Fi adapter (about US$15, a chipset with good Linux support such as MT7612U) is added only where a small mosque's internet arrives over Wi-Fi:

  | Setup | Phones and screen players connect to | Internet comes from |
  |---|---|---|
  | **Small** (up to about 15 phones) | the hub's built-in Wi-Fi as a hotspot | Ethernet, or the mosque Wi-Fi / a phone hotspot through the USB adapter |
  | **Large** (up to 100 phones) | an external access point on the hub's Ethernet port | the mosque Wi-Fi or a phone hotspot through the hub's built-in Wi-Fi |

  No other combinations are supported. The setup page offers only these two.
- **More than one screen per mosque** (decided 22 November 2026):
  - The **hub** drives the main TV, runs the phone network and serves both the phone page and every screen.
  - Each extra TV gets a **screen player** (Pi Zero 2 W). It joins the hub's network, the same one the phones use, and shows `http://<hub>/tv?screen=<id>`, so screen targeting (for example women's hall only) still works.
  - Players need no internet, no sync and no cloud token. They hold only a pairing key for their hub.
  - Players count towards the small setup's limit of about 15 devices.
  - Client isolation means phones cannot reach players, and players can reach only the hub.
  - The phone page shows mosque-wide content, and the phone count excludes players.
- **Network:** an open network by default, with an optional password. The network name (SSID) is set per mosque, for example "Masjid Al-Ikhlas – Info".
  - The hotspot must offer 2.4 GHz, on the hub's built-in Wi-Fi and as a required setting on external access points, because the screen players (Pi Zero 2 W) have 2.4 GHz-only radios and cannot join a 5 GHz-only network.
- **Captive portal:**
  - dnsmasq hands out addresses and answers every DNS name with the Pi's address.
  - kiosk-agent answers the Apple, Android and Windows connectivity checks so that the sign-in sheet opens the phone page.
  - The page is also reachable at `http://masjid.local` and at the Pi's IP address.
- **Isolation:**
  - No routing to the internet (`ip_forward=0`).
  - nftables allows only DHCP, DNS and HTTP from the hotspot side.
  - Client isolation is on, both in hostapd and as a required setting on external access points.
  - No admin, SSH or management endpoints are reachable from the hotspot side.
- **Captive sheet limits:** iOS's captive-portal mini-browser blocks some features, including background audio. The phone page shows a short "Open in your browser" hint with the address.
- **No offline service worker:** a page served over plain HTTP can't register one, so the phone page relies on HTTP caching and small pages.
- **Media:**
  - Audio is served with HTTP range requests.
  - Video is played on phones from a reduced 480p variant (about 1 Mbps). The dashboard makes this variant in the uploader's browser before upload, so neither the hub nor the cloud has to convert video.
- **Load target:** 100 concurrent phones browsing, 30 of them streaming audio, plus up to 3 screen players, on a Pi 4 1 GB hub with an external access point. This is checked in the hardware test (§12, step 0).

### 7.4 Sync

- **Only hubs sync with the cloud.** One device per mosque means 1,000 syncing devices at 1,000 mosques, however many TVs there are. Players get everything from their hub.
- **Publishing** *(call made in review, so it scales to 1,000 mosques on one Supabase Pro project)*. When content changes, an Edge Function builds the mosque's snapshot once and writes three things to R2:
  - the full content snapshot as JSON (small, so it is sent whole rather than as diffs);
  - a media list with SHA-256 checksums;
  - a tiny `version` file.

  Devices never query the database to find out whether something changed.
- **Polling:** a device reads its mosque's `version` file every 5 minutes when online, and also at boot and when the network comes back. This is a cheap R2 read (Class B operation), not an Edge Function call.
- **Fetching:** only when the version has changed does the device call `device-sync`, which returns short-lived signed R2 URLs for the snapshot and any media the device is missing.
- **Authentication:** a per-device token issued at pairing, stored hashed in the database and revocable from the dashboard. The version file path contains a random per-mosque key, and it reveals nothing except a number.
- The device downloads only media it doesn't already have, resumes partial downloads, verifies checksums, swaps the snapshot atomically and acknowledges the version.
- **Heartbeat:** every 30 minutes, plus at each sync, the hub reports its health and the health of its players: software version, free disk space, temperature, memory use, clock drift, last successful sync, and the anonymous phone count.
- **Fleet view:** the dashboard shows each hub and screen as online, offline (with how long) or out of date.

### 7.5 Device setup and software updates

- **Two SD-card images:** one for hubs and one for screen players.
- **Hub first boot:**
  - The TV shows a pairing code and a temporary setup network.
  - The installer joins that network from a phone, chooses the internet connection (Ethernet, Wi-Fi or a phone hotspot) and enters the code.
  - A manager then assigns the hub to a mosque in the dashboard.
- **Player first boot:**
  - The player joins the nearest hub network it can find and shows a 4-digit code on its TV.
  - Someone at the hub's setup page (or a manager in the dashboard) enters the code and names the screen, for example "Women's hall".
  - Pre-paired kits shipped by the team skip this step.
- **Local setup mode after installation** *(call made in review)*. This is for changing the internet connection, fixing the clock or re-pairing.
  - **To open it:** a manager clicks "Open setup" in the dashboard (if the hub is online), or someone on site unplugs and replugs the hub's power three times within 2 minutes. The power-cycle pattern works on every model, including the Pi 4, which has no power button.
  - **What happens:** the device opens a temporary setup network for 15 minutes and shows a new one-time code on the TV.
  - **Who can use it:** only a person who can see the TV can enter the code, so being on the hall's Wi-Fi is not enough.
  - **Separation:** setup never runs on the worshipper hotspot.
  - It also opens automatically when the clock is not trusted (§7.2).
  - Remote shell access stays off.
- **Software updates (OTA):**
  - kiosk-agent downloads signed release bundles from R2. They are signed with ed25519, and the public key is baked into the image.
  - It installs them into an A/B directory, restarts, and rolls back automatically if the health check fails within 2 minutes.
  - The hub also downloads player updates and passes them on to its players over the local network.
  - Releases roll out in rings: a few pilot mosques first, then everyone.

### 7.6 Cloud and dashboard

- **Dashboard:** a Next.js web app with an Indonesian and English interface, usable on a phone. Login uses Supabase Auth (email with password or magic link).
- **Roles:**
  - Platform admin: everything.
  - Mosque owner: manages the mosque, its managers and its screens.
  - Mosque editor: manages content.
- **Data isolation:** enforced by Postgres row-level security (RLS) on mosque membership; platform admin rights come from a JWT claim. Every content change is written to an audit log.
- **Main data (sketch):**
  - `mosques`: name, logo, address, coordinates, timezone, hotspot SSID
  - `mosque_members`: user, mosque, role
  - `devices`: mosque, role (hub or player), screen name, token hash (hubs only), parent hub (players), last heartbeat, software version, status
  - `prayer_settings`: method, adjustments, timetable overrides, Hijri offset
  - `iqamah_rules`, `jumuah`
  - `sermons`: date, title (ID/EN), khatib, imam, optional audio
  - `classes`: recurring weekly kajian with title, teacher, day and slot (for example "after Maghrib")
  - `events`, `announcements`: start/end schedule, target screens, ID/EN text
  - `media`: type, R2 key, size, checksum, variants, credit, licence
  - `quotes`: verse or hadith with source; platform or mosque owned
  - `news`: platform owned, short ID/EN text, publish window
  - `gallery_photos`: platform or mosque, credit, licence
  - `themes`: JSON, platform owned, optional schedule
  - `mosque_theme`: selected theme plus scheduled overrides
  - `hidden_platform_items`: per mosque
  - `content_versions`: a counter per mosque, bumped on any change
- **Uploads:**
  - **Images:** the browser resizes them to at most 1920 px before upload.
  - **Video:** must be MP4 H.264, at most 1080p and at most 200 MB. The browser also makes the 480p phone version, for example with ffmpeg.wasm, and uploads both.
  - **Audio:** must be MP3 or M4A.
  - **Delivery:** files go straight to R2 through signed upload URLs from an Edge Function.
- **Themes:** stored as JSON (schema in §8). The dashboard validates them against the schema and checks text contrast before saving: WCAG AA, 4.5:1 for body text and 3:1 for large numbers, on every period background and role colour.

### 7.7 How mosques join

- **Phase 1 (pilot and first 100 mosques):** the platform team creates each mosque, invites its owner by email and ships pre-flashed, pre-paired devices. The committee only plugs in the TV and chooses the internet connection on the setup page.
- **Phase 2: application.** A public "Daftarkan masjid" form collects:
  - the mosque's name, address and map location;
  - the contact person and their role in the committee (takmir or DKM);
  - a phone or WhatsApp number;
  - a photo of the mosque front.

  A platform admin reviews each application, confirms by phone, and approves it, which creates the mosque and sends the owner invite. Applications can be rejected with a reason.
- **Phase 2: build your own device.** The SD images, hardware list and setup guide are published openly. Self-builders may also try other boards (Pi 5, other single-board computers, used mini PCs) at their own risk. Only the reference hardware is supported by the team. A device prepared by a mosque pairs exactly like one shipped by the team: the TV shows a pairing code and an approved owner enters it in the dashboard. Devices cannot be paired to a mosque that has not been approved.
- **Volunteer installers** (phase 2, optional): an "installer" role can pair devices for mosques that asked for help, without access to their content.

### 7.8 Open source and self-hosting

- **One public repository** for the device agent, the screen and phone pages, the dashboard, the Supabase migrations and the image build scripts.
- **Self-hosting:** documented, so a foundation or another country can run its own copy with its own Supabase project and R2 bucket.
- **Content licences** are separate from the code licence. Quran text, translations, audio and photos each carry their own licence, which is stored with the content and shown in an "About and credits" page on the phone.

### 7.9 Support features: sponsors, donations and credits

These are product features that let mosques and the platform raise support without harming the place of worship. The funding strategy itself is in the companion document.

- **Donation QR (QRIS):** each mosque can upload its own QRIS image and a short text, for example "Infaq pembangunan tempat wudhu, target Rp 50 juta".
  - It appears as a rotating announcement on the TV and as a card on the phone page.
  - An optional progress bar is updated by the mosque by hand.
  - The money goes directly to the mosque. The platform never handles it.
- **Sponsor credits:** a sponsor (for example a local halal business, an Islamic school, a hospital or a bank's CSR programme) gets a short message with an optional logo, marked "Didukung oleh / Supported by".
  - **Where:** by default only on the phone page (a card near the bottom of Home).
  - **On the hall TV:** a separate setting per mosque, **off by default**. Only the mosque owner can switch it on, and one tap removes all sponsor credits from the TV.
  - **Who controls it:** the platform team can propose a sponsor item to a mosque but has no way to publish one to a screen. The audit log records who approved and who removed each credit.
  - **Contracts:** agreements are per mosque, with no guaranteed reach (number of screens) and no penalty when a mosque removes a credit.
- **Sponsored agenda items:** a sponsor can be credited on an event, for example "Santunan anak yatim, didukung oleh …".
- **Rules built into the software, which mosques cannot switch off:**
  - No sponsor content during quiet periods (prayer).
  - Never in the verse tile, the Quran reader or the prayer-time tiles.
  - At most 1 in 4 slots of the announcement rotation.
  - No animation or sound.
  - Every sponsor item must be approved by the mosque owner before it shows, even when the platform team arranged it.
  - Sponsors come from an allowed category list kept by the platform: no interest-based finance products, gambling, tobacco, political campaigns, or anything the mosque rejects.
- **Platform supporters:** organisations that fund the project as a whole get a credit on the phone page's "About" screen and in the setup screen, not on the prayer-hall TV.
- **Reporting:** sponsors get a monthly count of how many screens showed their message and for how long. No data about worshippers is included.
- **Extra data:** `donation_campaigns`, `sponsors` (with category and approval state), `sponsor_items` (target mosques/screens, schedule) and `supporters`.

### 7.10 Security and privacy summary

- Device tokens are scoped to one device and its mosque's content, and can be revoked.
- Software bundles are signed.
- There is no remote shell by default. Remote support access is a later decision.
- The hotspot is isolated as described in §7.3.
- No worshipper data is collected: no accounts, no tracking, DHCP leases only, and only an anonymous count of connected phones.

## 8. Visual design (approved)

The approved direction is **Langit Nusantara**. It combines direction A (a sky that follows the prayer periods, with the sun on an arc) and direction C (a fixed colour for each content role, heavy display numbers, an agenda tile and a news ticker). It adds:

- the mosque name as a heading, with a logo slot (the eight-point star until a logo is uploaded);
- a thin-line Islamic star pattern at low opacity;
- real, credited photos.

**TV layout** (1920 × 1080), with the mosque name and clock in a header band, a 12-column by 6-row grid, and a ticker at the bottom:

| Tile | Columns | Rows |
|---|---|---|
| Hero: arc, next prayer, countdown, adhan and iqamah | 1–6 | 1–3 |
| Photo slideshow | 7–9 | 1–3 |
| Verse or hadith | 10–12 | 1–3 |
| Six prayer times | 1–6 | 4–5 |
| Announcement | 1–6 | 6 |
| Friday sermon | 7–9 | 4–6 |
| Agenda | 10–12 | 4–6 |

**Phone layout:**
- A header with the mosque name, a hero card and a prayer-time strip.
- Bento tiles for Quran, Classes, Audio, the photo gallery and video.
- Cards for the verse, sermon, agenda and announcement.
- Tabs: Home, Quran, Classes.

**Theme file schema** (one JSON file per theme):

```json
{
  "id": "langit-nusantara",
  "name": "Langit Nusantara",
  "fonts": { "display": "...", "body": "...", "arabic": "..." },
  "sky": {
    "subuh|pagi|siang|ashar|maghrib|isya": {
      "gradient": ["#top", "#middle", "#bottom"],
      "text": "#", "muted": "rgba()", "tile": "rgba()", "tileBorder": "rgba()"
    }
  },
  "roles": {
    "next":   { "bg": "#", "fg": "#" },
    "verse":  { "bg": "#", "fg": "#", "accent": "#" },
    "sermon": { "bg": "#", "fg": "#", "accent": "#" },
    "agenda": { "bg": "#", "fg": "#", "accent": "#" },
    "ticker": { "bg": "#", "fg": "#", "chipBg": "#", "chipFg": "#" }
  },
  "pattern": { "kind": "star8 | hex6", "size": 132, "opacity": 0.1 },
  "shape": { "radius": 24, "heroRadius": 36 },
  "sun": { "day": "#", "night": "#" }
}
```

**Themes and fonts:**
- **Starting themes:** Langit Nusantara (default), Teduh (light by day, dark from Maghrib), and Ramadan (seasonal).
- **Fonts are shipped with the device software.** A theme may only name fonts from that bundled set, so a theme never needs internet to display. The bundled set is: Bricolage Grotesque, Plus Jakarta Sans, Marcellus, Figtree, Noto Naskh Arabic and Amiri, all under the SIL Open Font License.

## 9. Quran and audio

- **Arabic text:** Tanzil Uthmani text, bundled with the device software, not synced per mosque.
- **Translations:** one Indonesian and one English translation, bundled. Non-commercial licences are acceptable because the platform is free.
  - **Candidates:** the Kemenag Indonesian translation and Saheeh International for English, both distributed through Tanzil for non-commercial use.
  - The platform team confirms written permission or licence terms with each rights holder before the pilot.
  - The data format allows adding more translations later.
- **Recitation audio** *(call made in review)*: one reciter, **per-ayah** files, so the reader can play from any ayah and highlight the ayah being recited.
  - A well-known qari from the EveryAyah collection at 64 kbps is about 0.6–1 GB, subject to the same permission check.
  - It is bundled on the SD image or downloaded once after setup.
- **Phone reader:**
  - surah list, surah view with ayah numbers, and translation on or off;
  - font size control;
  - "continue reading" stored in the phone's own browser storage, with no account.

## 10. Hardware kits

**Hub kit (one per mosque)**
- Raspberry Pi 4, 1 GB
- Official 15 W USB-C power supply
- Case with a passive heatsink
- DS3231 real-time clock module, without a charging circuit, with a CR2032 battery
- 32 GB high-endurance microSD card
- Micro-HDMI to HDMI cable
- **Only where a small mosque's internet arrives over Wi-Fi:** a USB Wi-Fi adapter with good Linux support (§7.3)
- **Optional, for more than about 15 phones:** a PoE ceiling access point with client isolation (for example TP-Link Omada EAP225 or similar) and a PoE injector, connected to the hub's Ethernet port

**Screen player kit (one per extra TV)**
- Raspberry Pi Zero 2 W
- 5 V 2.5 A micro-USB power supply
- Case
- 16 GB microSD card
- Mini-HDMI to HDMI cable

## 11. Costs at 100, 250, 500 and 1,000 mosques

Prices were checked on 22 November 2026; recheck before buying.

**Assumptions:**
- One hub per mosque.
- 0.5 extra screens per mosque on average.
- 40% of mosques need an external access point.
- 30% of mosques need the USB Wi-Fi adapter.
- 3 GB of new media per mosque per year (sermon and class audio, photos, short videos).
- Sync and heartbeat work as in §7.4. Only hubs talk to the cloud.
- US$1 is about Rp 16,500.

### Running costs per month, at the end of year one

| | 100 mosques | 250 | 500 | 1,000 |
|---|---|---|---|---|
| Devices that talk to the cloud (hubs) | 100 | 250 | 500 | 1,000 |
| Supabase Pro (database, logins, Edge Functions) | $25 | $25 | $25 | $25 |
| Supabase compute upgrade, Micro to Small (safety margin) | – | – | $5 | $5 |
| Edge Function calls (1.44 M at 1,000 hubs, within the 2 M included) | – | – | – | – |
| Cloudflare R2 storage ($0.015/GB, first 10 GB free) | ~$4 | ~$11 | ~$22 | ~$45 |
| R2 reads for version checks (8.6 M at 1,000 hubs, within the 10 M free) | – | – | – | – |
| Dashboard hosting (Cloudflare Pages/Workers) | $0 | $0 | $5 | $5 |
| Domain, email (free tier), error monitoring (free tier) | ~$1 | ~$1 | ~$1 | ~$1 |
| **Total per month** | **~$30** | **~$37** | **~$58** | **~$81** |
| Per mosque per month | ~$0.30 | ~$0.15 | ~$0.12 | ~$0.08 |
| **Year one total, approximately** | **~$330 (Rp 5.5 jt)** | **~$400 (Rp 6.6 jt)** | **~$640 (Rp 10.5 jt)** | **~$880 (Rp 14.5 jt)** |

Storage keeps growing each year. If audio uploads are heavier than assumed, move recordings older than 12 months to R2 Infrequent Access.

### Hardware, one-time

**Why these models:** 2 GB and larger Raspberry Pi models rose three times in 2026 (the Pi 4 2 GB is now $67.50 and the Pi 5 2 GB $77.50). The 1 GB models (Pi 4 $35, Pi 5 $45) and the Pi Zero 2 W ($15) kept their prices.

| Hub kit | US$ |
|---|---|
| Raspberry Pi 4, 1 GB | 35 |
| Official 15 W power supply | 8 |
| Case with heatsink | 6 |
| DS3231 clock module with battery | 3 |
| 32 GB high-endurance microSD | 9 |
| Micro-HDMI to HDMI cable | 4 |
| **Kit at list prices** | **65** |
| **Planning figure in Indonesia** (import, shipping, about 20%) | **~78 (Rp ~1.3 jt)** |

| Screen player kit | US$ |
|---|---|
| Raspberry Pi Zero 2 W | 15 |
| Power supply, case, 16 GB microSD, mini-HDMI cable | 20 |
| **Kit at list prices** | **35** |
| **Planning figure in Indonesia** | **~42 (Rp ~700 rb)** |

| Extras | US$ |
|---|---|
| USB Wi-Fi adapter, small mosques with Wi-Fi internet only | ~18 (Rp ~300 rb) |
| Ceiling access point plus PoE injector, large mosques only | ~75 (Rp ~1.2 jt) |

| | 100 mosques | 250 | 500 | 1,000 |
|---|---|---|---|---|
| Hub kits | $7,800 | $19,500 | $39,000 | $78,000 |
| Screen players (0.5 per mosque) | $2,100 | $5,250 | $10,500 | $21,000 |
| Access points (40% of mosques) | $3,000 | $7,500 | $15,000 | $30,000 |
| USB Wi-Fi adapters (30% of mosques) | $540 | $1,350 | $2,700 | $5,400 |
| Spares (5%) | $670 | $1,680 | $3,360 | $6,720 |
| **Hardware total** | **~$14,100 (Rp ~233 jt)** | **~$35,300 (Rp ~582 jt)** | **~$70,600 (Rp ~1.16 M)** | **~$141,100 (Rp ~2.33 M)** |

This is less than half the earlier one-Pi-5-per-screen plan, which came to about $31,500 for 100 mosques and $315,000 for 1,000.

**Not included:**
- TVs. Most mosques already have one.
- Installation trips.
- Staff time.

**If the 1 GB hub fails the hardware test:** switching hubs to the Pi 5 2 GB (about $100 per kit in Indonesia) adds about $22 per mosque, which is still about $160 per mosque.

**Planning figure:** about **US$140 (Rp ~2.3 jt) per mosque**, one-time. Hosting stays under US$100 a month even at 1,000 mosques.

## 12. Suggested build order

0. **Hardware test, before anything is bought in bulk** (2–3 weeks). Prove that the cheapest hardware can carry the job, using a rough prototype of the TV page:
   - A Pi 4 1 GB hub runs the TV page, the hotspot and kiosk-agent for 7 days without memory problems.
   - It serves 100 simulated phones (30 streaming audio) and 3 players.
   - A Pi Zero 2 W player shows the TV page with the photo slideshow and a video clip smoothly.
   - Each renderer is tried (WPE first, Chromium as fallback) and memory is measured at the end.
   - If the hub fails, switch to the Pi 5 2 GB and update §11.
1. **Offline TV device.** kiosk-agent with prayer engine, local snapshot loaded from a file, the Langit Nusantara TV page and the clock-trust rules.
2. **Cloud and sync.** Supabase schema with RLS, a dashboard for mosque content and prayer settings, device pairing, `device-sync` and media sync.
3. **Phone page.** Captive portal, hotspot isolation, the phone layout, Quran reader and audio.
4. **Fleet and platform.** Platform content, themes in the dashboard, software updates (hub and players), the fleet view, screen player pairing and the two setup images.
5. **Pilot with 20 mosques** before committing to 100. Each mosque names a main editor and a backup before installation. The pilot measures, at 30 and 90 days:
   - whether editors post a second update without prompting;
   - whether the backup can correct a wrong event time;
   - whether a new editor can take over from the written handoff;
   - support minutes per mosque;
   - screen failures.
6. **Support features** (§7.9) and the public application form (§7.7), ready before the next batches.

## 13. Left to the builder

- Exact libraries: HTTP server, dashboard deployment target (Vercel or Cloudflare Pages), migration tooling, and the kiosk compositor and renderer setup.
- How players find their hub on the network: mDNS, or a fixed address on the hub network.
- Repository layout, CI, test strategy and the format of software bundles.
- The precise sync manifest format and retry and backoff timings.
- How empty tiles fold on the TV grid, within the approved look.
- Whether the phone page and the TV page share components or only styles.

## 14. Decisions from the product owner (22 November 2026)

- The platform is always free and open source. Non-commercial content licences are acceptable.
- No preference yet for translations or reciter; candidates are in §9, pending permission.
- Scale: 100 mosques in year one, with costs planned for 250, 500 and 1,000 (§11).
- Onboarding: the team creates accounts and prepares devices first. Mosques can later apply and build their own devices (§7.7).
- Funding through sponsor messages, sponsored agenda items and donation QR codes, plus other ideas (§7.9 and the funding and growth document).
- **Hardware:** use the cheapest reliable devices, one Raspberry Pi 4 1 GB hub per mosque plus a Pi Zero 2 W screen player for each extra TV (§6.1), subject to the hardware test (§12, step 0).

## 15. Calls made in review (please check)

1. **Clock trust:** the rules for trusted and untrusted time, the 30-day "not verified" badge, and manual time setting (§7.2).
2. **Network setups:** two supported setups, with a USB Wi-Fi adapter only where a small mosque's internet arrives over Wi-Fi (§7.3).
3. **Screen players** show the hub's screen over the local Wi-Fi and never talk to the cloud. Without the hub they keep showing times for up to 24 hours (§7.2, §7.3).
4. **On-site setup mode:** unplugging and replugging the hub three times within 2 minutes, or the dashboard button, with a one-time code on the TV (§7.5).
5. **Quiet periods:** covering Jumu'ah, Tarawih and Eid, with default lengths (§7.2).
6. **Version polling:** devices poll a version file on R2, so costs stay flat as the number of mosques grows (§7.4).
7. **Per-ayah recitation audio** (§9).
8. **Code licence:** AGPL-3.0 (§1).
9. **Sponsor rules:** the rules in §7.9 can't be switched off by mosques.
10. **Renderer:** WPE WebKit first, Chromium as fallback; nightly renderer restart (§7.1).
11. **Phone video versions** are made in the uploader's browser, not on the hub (§7.6).
