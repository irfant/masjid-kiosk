# Hardware test results

## Pending hardware run: hub install

Not yet run: needs a Raspberry Pi 4 (1 GB) with fresh Raspberry Pi OS Lite 64-bit (Bookworm), a DS3231 RTC fitted, and HDMI to a 1080p TV. The software side (bats tests, `install.sh --dry-run`, bundle smoke test) is covered by automated tests.

- [ ] Build (`corepack pnpm@9.15.0 -r build`), copy the repo to the Pi, run `sudo devices/hub/install.sh --timezone Asia/Jakarta` (the mosque's IANA zone; Asia/Makassar for WITA, Asia/Jayapura for WIT), then `sudo reboot`. `timedatectl` shows that zone.
- [ ] Install a snapshot: `sudo install -o masjid -m 0644 fixtures/sample-snapshot.json /var/lib/masjid/current.json` (or the soak snapshot, below). The TV picks up an edited file only when its `version` number is higher than before.
- [ ] Boot to TV: the TV page is on screen within 60 s of power-on.
- [ ] `systemctl status masjid-agent`: active, listening on port 80 as user `masjid` (proves `CAP_NET_BIND_SERVICE`), RSS < 150 MB (hard limit `MemoryMax=200M`).
- [ ] `systemctl show -p MemoryMax masjid-agent` reports 209715200; if it shows infinity, the cgroup memory controller is off: check `/boot/firmware/cmdline.txt` for `cgroup_enable=memory cgroup_memory=1` and add it if missing.
- [ ] Chromium fallback: set `chromium` in `/etc/masjid/renderer`, re-run `install.sh`, reboot: the TV page renders under cage.
- [ ] `cog --version` and the WPE WebKit version are >= 2.38 (the TV page uses `AbortSignal.timeout`). If older, put `chromium` in `/etc/masjid/renderer` and re-run `install.sh`.
- [ ] `dmesg | grep -i rtc` and `cat /sys/class/rtc/rtc0/since_epoch` work; `fake-hwclock` is gone (`dpkg -s fake-hwclock` fails); `hwclock --version` works (package `util-linux-extra`).
- [ ] `systemctl status masjid-rtc-load` ran before `masjid-agent` at boot without error; `systemctl list-timers masjid-rtc-save.timer` shows an hourly run.
- [ ] Offline boot: pull Ethernet and Wi-Fi, power-cycle; `date -u` equals `sudo hwclock --get --utc` within 2 s, and `curl -s localhost/api/time` reports `trusted` or `unverified`, never `rtc-mismatch`.
- [ ] RTC written from NTP: with the network back for at least 1 h, `timedatectl` shows `System clock synchronized: yes`, `journalctl -u masjid-rtc-save` shows an `hwclock --systohc` run, and `sudo hwclock --get --utc` equals `date -u` within 2 s.
- [ ] Offline power-cycle: pull Ethernet and Wi-Fi, power-cycle, the TV shows correct prayer times from the RTC.
- [ ] RTC battery removed, offline power-cycle: the TV shows "Jam belum disetel", the header clock shows `--:--` and no dates.
- [ ] Sticky "not set": offline, `sudo date -s '-10 min'`; within a minute the TV shows "Jam belum disetel"; it stays so after the clock passes the old time again and after `sudo systemctl restart masjid-agent`; reconnecting the network (NTP sync) clears it within a minute.
- [ ] `systemctl list-timers masjid-renderer-restart.timer` shows 01:00; during a quiet period `sudo systemctl start masjid-renderer-restart.service` does not restart the kiosk, outside one it does.
- Note (by design): while the agent is down the kiosk unit waits indefinitely for it and holds graphical.target's start job, so the TV stays black until the agent answers; check `systemctl list-jobs` shows this, not a failure.
- [ ] `sudo pkill cog`: the kiosk comes back within a few seconds. `swapon --show` lists zram (zstd, 50%). `systemctl show -p RuntimeWatchdogUSec` reports 15 s.

## Pending hardware run: 7-day soak

Not yet run: needs a Raspberry Pi 4 (1 GB) hub with the hub install above done, a Raspberry Pi Zero 2 W player, two 1080p TVs, a laptop on the hub's Ethernet, and ideally a few real phones. Everything below the physical steps is automated and tested: `analyse.mjs` (vitest), the shell scripts' dry-runs and staged installs (bats), `loadtest.mjs --dry-run`, and a local smoke run of `loadtest.mjs` against the dev hub (10 phones, 3 audio clients, 30 s: p95 24 ms, 0 errors). Note `--phone-rps` (default 1 request/s per phone) is a stress upper bound; each of the 100 phones is a real autocannon connection.

Tools live in `devices/hardware-test/`: `make-sample-media.sh`, `make-soak-snapshot.mjs`, `memlog.sh` (+ `install-memlog.sh`, `systemd/`), `loadtest.mjs`, `analyse.mjs`, `ap/setup-test-ap.sh`, `player/setup-player.sh`.

### Procedure

**A. Rig set-up (day 0)**

1. On the laptop (Node >= 22, ffmpeg): `corepack pnpm@9.15.0 install`, then `devices/hardware-test/make-sample-media.sh` (writes `fixtures/media/generated/sample.mp3` 64 kbps mono 30 min and `sample.mp4`; both git-ignored), then `node devices/hardware-test/make-soak-snapshot.mjs` (writes `fixtures/media/generated/soak/current.json`, dated from today: sermon on the coming Friday, events over the next weeks, announcements without expiry, 30 photo slides of 1920 px and one video slide using `sample.mp4`; media in `fixtures/media/generated/soak/media/`).
2. Copy media and snapshot to the hub: `scp -r fixtures/media/generated <user>@<hub>:/tmp/m/` then on the hub `sudo mkdir -p /var/lib/masjid/media/generated && sudo cp /tmp/m/generated/sample.mp3 /var/lib/masjid/media/generated/ && sudo cp /tmp/m/generated/soak/media/* /var/lib/masjid/media/ && sudo chown -R masjid:masjid /var/lib/masjid/media` and `sudo install -o masjid -m 0644 /tmp/m/generated/soak/current.json /var/lib/masjid/current.json`. The TV reloads a snapshot only when its `version` is higher; re-running `make-soak-snapshot.mjs` sets a new one. Check `curl -sI -H 'Range: bytes=0-99' http://<hub>/media/generated/sample.mp3` answers `206` (the path `loadtest.mjs` streams), and that the main TV's photo tile shows the test-pattern video within the first minute (it is the fourth slide).
3. Hub, renderer `cog` (`/etc/masjid/renderer`), the soak snapshot from step 2 on the main TV: `sudo devices/hardware-test/install-memlog.sh`.
4. Hub test hotspot: `sudo devices/hardware-test/ap/setup-test-ap.sh` (note the printed passphrase). SSID `MasjidTest`, 2.4 GHz ch 6 (the Pi Zero 2 W player is 2.4 GHz-only), `ap_isolate=1`, hub at `192.168.50.1`. Run it from an Ethernet SSH session: the script refuses when your session comes in through wlan0 (override: `--force`). Check from a phone: join, open `http://192.168.50.1/tv`; two phones must not be able to reach each other.
5. Player (Pi Zero 2 W, Raspberry Pi OS Lite 64-bit, joined to `MasjidTest`; it will only see a 2.4 GHz network): `sudo devices/hardware-test/player/setup-player.sh --hub 192.168.50.1`, then `sudo reboot`. The second TV shows `http://192.168.50.1/tv?screen=women`, which renders the same soak snapshot: its photo tile must show the 30 photo slides and the `sample.mp4` video slide (muted, looping, paused under the quiet screen).
6. Both devices: after a few minutes `tail /var/log/masjid/mem.csv` shows one line per minute; the player's `agent_rss_kB` is 0. `systemctl list-timers masjid-renderer-restart.timer` shows 01:00 on both.
7. Note the start time and keep both TVs and both devices on for 7 days. Do not touch them except for the daily load test.

**B. Soak (days 1-7)**

8. Once a day, at a different hour each day, including once during an Ashar quiet period, from the laptop on the hub's Ethernet: `node devices/hardware-test/loadtest.mjs --hub http://<hub-ethernet-ip> --phones 100 --audio 30 --minutes 30 | tee loadtest-dayN.json`. Look at the player TV during each run: is the slideshow and video smooth? Record yes/no.
9. Take a photo of each TV once a day. Note any freeze, blank screen, reboot or visible stutter, with time.

**C. Analysis (day 7)**

10. `scp <hub>:/var/log/masjid/mem.csv hub-mem.csv`, `scp <player>:/var/log/masjid/mem.csv player-mem.csv`.
11. `node devices/hardware-test/analyse.mjs hub-mem.csv` and `node devices/hardware-test/analyse.mjs player-mem.csv --player`. Exit code 0 means `pass`.
12. Fill in the table below, add the photos, commit as `test(hardware): 7-day hub and player soak results`.

### Pass criteria (verbatim from the plan)

- hub: `pass`, p95 latency < 500 ms, 0 errors;
- player: `pass` with a minimum available above 60 MB, plus a smooth slideshow and video as judged on the TV.

`pass` is the `analyse.mjs` result (reasons are listed in its `failures` field): minimum available >= 100 MB (hub) or strictly above 60 MB (`--player`), no OOM event, and renderer growth within 24 h strictly below 20% on every day (renderer RSS just after the 01:00 restart against its maximum before the next restart). It also requires proof that this was measured (ruling R21): the log covers at least 156 h (`--min-hours`), no gap between samples over 10 min (`--max-gap-min`), a renderer reading in at least 95% of rows, at least 6 nightly restart windows found (`--min-periods`), and renderer RSS actually lower after each restart than at the end of the previous day.

### Decision rule

1. **Hub fails with WPE (cog):** put `chromium` in `/etc/masjid/renderer`, re-run `sudo devices/hub/install.sh`, reboot, and repeat the soak for 48 h (same logging, load test at least twice, `analyse.mjs` on the 48 h log).
2. **Still fails with Chromium:** record the decision to use the Raspberry Pi 5 2 GB as the hub, and update spec §5 (hardware), §10 and §11 in the same commit as this file.
3. **Player fails:** record the numbers; decide between a larger player board and lighter screen content, and update spec §5 accordingly.
4. **Both pass:** the Pi 4 1 GB hub and Pi Zero 2 W player are the bill of materials; note it in spec §5.

**Production note:** the production hotspot (Plan 3) must also be 2.4 GHz-compatible, because the screen players are Pi Zero 2 W boards, which cannot use 5 GHz.

### Results

| Device | Renderer | Duration | Min available (MB) | OOM events | Renderer growth 24 h (%) | p95 latency (ms) | Errors | Smooth slideshow and video | Pass |
|---|---|---|---|---|---|---|---|---|---|
| Hub (Pi 4 1 GB) | cog | 7 d | | | | | | n/a | |
| Player (Pi Zero 2 W) | cog | 7 d | | | n/a | n/a | n/a | | |
| Hub, Chromium retry (if needed) | chromium | 48 h | | | | | | n/a | |

Load test runs (`loadtest.mjs --phones 100 --audio 30 --minutes 30`):

| Day | Local time | Quiet period? | p95 browse (ms) | p95 audio chunk (ms) | Errors | Audio underruns | Player TV smooth? |
|---|---|---|---|---|---|---|---|
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
| 6 | | | | | | | |
| 7 | | | | | | | |

Photos of both TVs: (add here)

Verdict and decision: (fill in)
