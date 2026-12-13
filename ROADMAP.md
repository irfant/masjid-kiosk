# Roadmap

The full design is in [`docs/specs/2026-11-22-masjid-kiosk-design.md`](docs/specs/2026-11-22-masjid-kiosk-design.md). This page is the short version.

## Done

- **Plan 1, offline hub core:** prayer times, the TV page, clock trust and themes.
- **Plan 2, cloud and sync:** a multi-mosque dashboard, pairing, sync and heartbeats.
- **Plan 3, phone page and mosque Wi-Fi:** the Quran reader, recordings, phone video copies and the hotspot.

## Next: hardware and field tests

- 7-day soak test on a Raspberry Pi 4 1 GB hub with a TV: [`docs/hardware-test/results.md`](docs/hardware-test/results.md).
- Real-phone hotspot checklist (Android and iPhone sign-in sheets, capacity): [`docs/hardware-test/phones.md`](docs/hardware-test/phones.md).
- Confirm permission for the Quran translations and recitation audio ([CREDITS.md](CREDITS.md)).

## Plan 4: more screens, fleet and production

- Pi Zero 2 W screen players for extra TVs, served by the hub.
- Over-the-air updates for hubs and players, with software versions.
- Production hosting and settings:
  - object storage CORS, plus a sweep of abandoned uploads;
  - a shared rate limiter, custom SMTP and hosted auth settings (sign-up closed);
  - scheduled jobs and batched republishing;
  - a pairing audit trail.

## Plan 5: sustainability and onboarding

- Optional sponsor content, kept off the prayer-hall TV by default.
- Donations through QRIS.
- Onboarding for new mosques: printed setup cards, short videos, and an application flow for mosques that want a kit.

Ideas and help are welcome: open an issue.
