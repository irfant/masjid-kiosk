# Phone field checklist: the mosque hotspot

Not yet run: needs a hub (Raspberry Pi 4) with `sudo devices/hub/install.sh` done, the hotspot turned on with `sudo masjid-net setup small` (built-in Wi-Fi) and these phones. The software side (config rendering, firewall rules, validation, dry-runs) is covered by `devices/hub/test/net.bats`; this list is what only real phones can show.

Phones to test (one row each in the results table):

- iPhone on the current iOS, and one on an older iOS (14 or 15 if you can find one)
- a Samsung (One UI)
- a low-end Android Go device

## Set up

1. `sudo masjid-net setup small`, then `sudo masjid-net status`: mode `small`, hotspot interface `wlan0`, `hostapd: active`, `dnsmasq: active`, SSID as expected, no password printed anywhere.
2. Hotspot is 2.4 GHz channel 6 by default. If the neighbourhood is crowded, `sudo masjid-net setup small --channel 1` (or 11) and note it.
3. Install a snapshot and build the phone page as usual so `http://10.80.0.1/m/` has content.
4. Mobile data ON for every test phone (it must stay on; that is part of the test).

## Per phone: open network

- [ ] Join the open network: the sign-in sheet opens by itself and shows the mosque page (`/m/`).
- [ ] The phone shows "no internet" (or similar) and keeps using mobile data: WhatsApp still sends and receives while connected.
- [ ] Audio plays inside the sign-in sheet (a recording, and a Quran verse with recitation downloaded).
- [ ] Audio plays after opening the same page in the normal browser.
- [ ] Close the sheet, then open `http://masjid.local/m/` in the browser: the page loads.
- [ ] Close the sheet, then open `http://10.80.0.1/m/`: the page loads.
- [ ] Switch language and font size, close and reopen: the choices are remembered.
- [ ] After a phone has joined, `journalctl -u hostapd -u dnsmasq --since -5min` on the hub shows no MAC addresses (hostapd logs warnings only).
- [ ] Phone does not need to be told "stay connected" more than once; it does not drop back to mobile-data-only Wi-Fi after a minute.

## Per phone: password set

Set a hotspot password in the dashboard (8 to 63 characters), wait up to 30 minutes for the hub to pick it up (the next heartbeat), or run `sudo systemctl restart masjid-agent` to make it immediate, then:

- [ ] The network name shows correctly, including the dash (the default names contain an en dash).
- [ ] The network is now listed with a lock; joining with the password works, with a wrong one it does not.
- [ ] `sudo masjid-net status` says `security: WPA2` and does not print the password.
- [ ] Everything under "open network" above, again.
- [ ] A password with a quote, a backslash and an inner space, for example `ka"ta\ban 12`, joins fine (hostapd reads it to the end of the line); one with a leading or trailing space is refused by the dashboard.
- [ ] Remove the password in the dashboard: the network is open again within 30 minutes (next heartbeat), or straight after `sudo systemctl restart masjid-agent`.

## On the hotspot: isolation and admin separation

From one phone on the hotspot, in the browser:

- [ ] `http://10.80.0.1/api/pairing` returns 404 (the admin routes answer only on the hub itself).
- [ ] `http://10.80.0.1/m/` loads.
- [ ] A site that is only on the internet (for example `https://example.com`) does not load over Wi-Fi: the hub gives no route.
- [ ] A connection to any other port on the hub fails at once instead of hanging (for example `http://10.80.0.1:8080/` shows "can't connect" within a few seconds, not a long spinner).
- [ ] Two phones on the hotspot cannot reach each other (client isolation): with a network scanner app on one, the other phone's address does not answer.

On the hub, after `masjid-net setup`: `grep nameserver /etc/resolv.conf` shows no `127.0.0.1` (dnsmasq must not become the hub's own resolver), `getent hosts <your cloud host>` resolves, and `timedatectl` still syncs.

From the hub: `sudo nft list ruleset` shows only DHCP, DNS, mDNS and port 80 accepted from the hotspot interface, and `cat /proc/sys/net/ipv4/ip_forward` prints 0.

## Results

Fill one row per phone. Result: pass, fail, or a short note.

| Phone | OS / browser | Sheet opens | Page in sheet | Audio in sheet | Audio in browser | Mobile data / WhatsApp | `masjid.local` | `10.80.0.1` | Password set | `/api/pairing` 404 | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| iPhone, current iOS | | | | | | | | | | | |
| iPhone, older iOS | | | | | | | | | | | |
| Samsung | | | | | | | | | | | |
| Android Go | | | | | | | | | | | |

## Large mosque (external access point)

Only if the mosque uses a separate access point: `sudo masjid-net setup large` makes the hub's `eth0` the hotspot side (hub at 10.80.0.1, DHCP and captive DNS as above, no hostapd). The access point must be 2.4 GHz capable, in bridge/AP mode (no DHCP of its own), with client isolation on. Wi-Fi (`wlan0`) is then the hub's uplink. Repeat the open-network checks with a phone on that access point.

## Known limits to check on the device

- The installer expects nothing else on port 53 (Raspberry Pi OS Lite does not run systemd-resolved by default). If `apt-get install dnsmasq` in `install.sh` complains it cannot start, check `ss -ltnup | grep :53` and record what holds the port.
- A phone that cached the old network may keep a stale lease for up to 30 minutes after the hub's address plan changes.
