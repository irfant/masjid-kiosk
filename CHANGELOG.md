# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org).

## [0.3.0] - 2026-12-13

First public source release. Not yet tested on real mosque hardware.

### Hub and TV (offline core)

- Prayer times by the Kemenag method with its *ihtiyat* margins, checked against published Kemenag schedules for many cities.
- Iqamah countdowns, Hijri dates and a quiet screen during prayer.
- Clock trust: the hub never shows prayer times from a clock it can't trust.
- The TV page has three themes: Langit Nusantara, Teduh and Ramadan. It shows announcements, the Friday sermon, an agenda, a daily quote, and credited photos and videos.
- The hub agent serves the TV page and keeps the last published content, so it works with no internet.

### Cloud and dashboard

- Multi-mosque Supabase backend with row-level security, an audit log and pgTAP tests.
- Committee dashboard (Next.js, Indonesian and English) with these pages:
  - prayer settings;
  - sermons, classes, agenda, announcements, quotes;
  - media, themes and members (owner and editor roles);
  - a TV preview.
- Device pairing with a 6-letter code, plus content sync and health heartbeats.

### Phone page and mosque Wi-Fi

- Phone page at `/m/` with these tabs: prayer times, Quran, classes, recordings and about.
- Quran reader with Indonesian and English translation and verse-by-verse recitation from audio stored on the hub. The text is pinned by checksum.
- Sermon and class recordings. Uploaded videos automatically get a smaller copy for phones, encoded in the browser.
- `masjid-net`: the hub's own 2.4 GHz hotspot with a sign-in sheet that opens the page. Phones can reach only the page, never the internet or each other. Its name and password are set from the dashboard; only the owner can see or change them.
- Phone preview in the dashboard, a phone load test and a field checklist.

[0.3.0]: https://github.com/irfant/masjid-kiosk/releases/tag/v0.3.0
