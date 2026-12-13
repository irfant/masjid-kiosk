# Security policy

Masjid Kiosk runs on hubs inside mosques, offers a Wi-Fi hotspot to the public, and stores committee accounts in the cloud. We take security reports seriously.

## Reporting a vulnerability

**Don't open a public issue.** Instead:

- use GitHub's private vulnerability reporting: **Security → Report a vulnerability** on this repository; or
- if that isn't available, contact the maintainer privately through their GitHub profile and ask for a private channel.

Please include what is affected (hub, hotspot, phone page, dashboard, device API or database), how to reproduce it, and the impact you see. You'll get an acknowledgement within 7 days. We'll keep you informed while we work on a fix and credit you in the release notes unless you'd rather we didn't.

## Supported versions

The project hasn't had a stable release yet. Fixes go to `main`.

## What we especially care about

- **The hotspot and the hub:**
  - a phone on the hotspot reaching anything other than the phone page, or reaching the internet or other phones;
  - a phone reaching admin or pairing endpoints;
  - the hotspot coming up open when a password was set.
- **Tenant isolation:** one mosque's users reading or changing another mosque's data, or editors doing what only owners may do (row-level security).
- **The device API:** pairing, sync and heartbeat; a device acting as another mosque.
- **Secrets:**
  - the Wi-Fi password appearing in logs, audit entries or API answers to editors;
  - service keys reaching the browser.
- **Content integrity:** anything that could make the hall TV show wrong prayer times or content the committee didn't publish.

## Out of scope

- Findings that need physical access to an unlocked hub: anyone who can reach the device can take its SD card.
- The local development stack's well-known keys and seed accounts in `supabase/`, which exist only for local development.
