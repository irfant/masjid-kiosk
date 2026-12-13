#!/usr/bin/env bats
# Run: npx --yes bats@1.11.0 devices/hub/test/net.bats
# masjid-net is exercised only against a throwaway MASJID_ROOT; nothing here touches the real system.
# MASJID_SYSTEMCTL points at a shim that records the systemctl calls the script would make.

setup() {
  NET="$(cd "$BATS_TEST_DIRNAME/../net" && pwd)"
  HUB="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
  T="$BATS_TEST_TMPDIR"
  export MASJID_ROOT="$T/root"
  mkdir -p "$MASJID_ROOT/var/lib/masjid" "$T/stubs"
  cat > "$T/stubs/systemctl" <<EOS
#!/bin/sh
echo "\$@" >> "$T/systemctl.log"
case "\$1 \$2" in
  "is-active "*) [ -n "\${SHIM_INACTIVE:-}" ] && { echo inactive; exit 3; }; echo active ;;
esac
exit 0
EOS
  chmod +x "$T/stubs/systemctl"
  : > "$T/systemctl.log"
  export MASJID_SYSTEMCTL="$T/stubs/systemctl"
  R="$MASJID_ROOT"
  HOSTAPD="$R/etc/hostapd/hostapd.conf"
}

netjson() { printf '%s' "$1" > "$R/var/lib/masjid/network.json"; }
snapshot() { (cd "$MASJID_ROOT" && find . | LC_ALL=C sort); }
hex() { printf '%s' "$1" | od -An -tx1 | tr -d ' \n'; }

@test "setup small renders hostapd, dnsmasq, nftables, avahi, sysctl" {
  run "$NET/masjid-net" setup small
  [ "$status" -eq 0 ]
  [ -f "$HOSTAPD" ]
  [ -f "$R/etc/dnsmasq.d/masjid.conf" ]
  [ -f "$R/etc/nftables.conf" ]
  [ -f "$R/etc/avahi/avahi-daemon.conf" ]
  [ -f "$R/etc/sysctl.d/90-masjid-net.conf" ]
  [ -f "$R/etc/NetworkManager/conf.d/90-masjid-ap.conf" ]
  grep -qx 'MODE=small' "$R/etc/masjid/net.conf"
  grep -qx 'AP_IF=wlan0' "$R/etc/masjid/net.conf"
  grep -qx 'UPLINK_IF=eth0' "$R/etc/masjid/net.conf"
  grep -qx 'CHANNEL=6' "$R/etc/masjid/net.conf"
  grep -qx 'interface=wlan0' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'bind-interfaces' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'except-interface=lo' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'dhcp-range=10.80.0.20,10.80.3.250,255.255.252.0,30m' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'address=/#/10.80.0.1' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'no-resolv' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'no-hosts' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'dhcp-option=3' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'dhcp-option=6,10.80.0.1' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'log-facility=/dev/null' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'allow-interfaces=wlan0' "$R/etc/avahi/avahi-daemon.conf"
  grep -qx 'host-name=masjid' "$R/etc/avahi/avahi-daemon.conf"
  grep -qx 'unmanaged-devices=interface-name:wlan0' "$R/etc/NetworkManager/conf.d/90-masjid-ap.conf"
  grep -q '10.80.0.1/22' "$R/etc/systemd/system/masjid-net-ap.service"
  # services enabled, hotspot address up before hostapd and dnsmasq
  grep -qx 'Requires=masjid-net-ap.service' "$R/etc/systemd/system/hostapd.service.d/masjid-net.conf"
  grep -qx 'Requires=masjid-net-ap.service' "$R/etc/systemd/system/dnsmasq.service.d/masjid-net.conf"
  grep -qx 'DAEMON_CONF="/etc/hostapd/hostapd.conf"' "$R/etc/default/hostapd"
  grep -Eq '^enable .*hostapd\.service' "$T/systemctl.log"
  grep -Eq '^enable .*dnsmasq\.service' "$T/systemctl.log"
  grep -Eq '^enable .*nftables\.service' "$T/systemctl.log"
  grep -Eq '^enable .*avahi-daemon\.service' "$T/systemctl.log"
  grep -Eq '^enable .*masjid-net\.path' "$T/systemctl.log"
  # no unresolved placeholders anywhere
  ! grep -rn '@[A-Z_]*@' "$R/etc" || false
}

@test "masjid-net and its unit pin the C locale (bracket ranges must mean ASCII)" {
  grep -qx 'export LC_ALL=C' "$NET/masjid-net"
  grep -qx 'Environment=LC_ALL=C' "$HUB/systemd/masjid-net.service"
}

@test "hostapd logs warnings only (no per-phone MAC addresses) and the SSID is UTF-8" {
  "$NET/masjid-net" setup small >/dev/null
  for k in logger_syslog=-1 logger_syslog_level=4 logger_stdout=-1 logger_stdout_level=4 utf8_ssid=1; do
    grep -qx "$k" "$HOSTAPD"
  done
}

@test "a normal password still works when the caller's locale is UTF-8" {
  netjson '{"ssid":"Masjid Nur","password":"sholat5waktu"}'
  LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8 "$NET/masjid-net" setup small >/dev/null
  grep -qx 'wpa=2' "$HOSTAPD"
}

@test "hostapd has ap_isolate=1 and 2.4 GHz" {
  "$NET/masjid-net" setup small >/dev/null
  grep -qx 'ap_isolate=1' "$HOSTAPD"
  grep -qx 'hw_mode=g' "$HOSTAPD"
  grep -qx 'channel=6' "$HOSTAPD"
  grep -qx 'ieee80211n=1' "$HOSTAPD"
  grep -qx 'wmm_enabled=1' "$HOSTAPD"
  grep -qx 'max_num_sta=20' "$HOSTAPD"
  grep -qx 'country_code=ID' "$HOSTAPD"
  grep -qx 'interface=wlan0' "$HOSTAPD"
  ! grep -q '^ieee80211ac\|^vht\|^hw_mode=a' "$HOSTAPD" || false
  # GNU stat first: on Linux `stat -f` is filesystem status and "succeeds" with other output.
  [ "$(stat -c %a "$HOSTAPD" 2>/dev/null || stat -f %Lp "$HOSTAPD")" = 600 ]
  run "$NET/masjid-net" setup small --channel 11
  [ "$status" -eq 0 ]
  grep -qx 'channel=11' "$HOSTAPD"
  run "$NET/masjid-net" setup small --channel 7
  [ "$status" -ne 0 ]
}

@test "nftables rejects everything but DHCP, DNS, mDNS and HTTP on the hotspot interface" {
  "$NET/masjid-net" setup small >/dev/null
  f="$R/etc/nftables.conf"
  grep -q 'iifname "wlan0" jump hotspot' "$f"
  # the hotspot chain, between its opening line and the first closing brace
  chain="$(sed -n '/chain hotspot {/,/^  }/p' "$f")"
  [ "$(printf '%s\n' "$chain" | grep -c 'accept')" -eq 5 ]
  printf '%s\n' "$chain" | grep -q 'udp dport 67 accept'
  printf '%s\n' "$chain" | grep -q 'udp dport 53 accept'
  printf '%s\n' "$chain" | grep -q 'tcp dport 53 accept'
  printf '%s\n' "$chain" | grep -q 'udp dport 5353 accept'
  printf '%s\n' "$chain" | grep -q 'tcp dport 80 accept'
  printf '%s\n' "$chain" | grep -q 'reject with tcp reset'
  printf '%s\n' "$chain" | grep -q 'reject with icmpx type admin-prohibited'
  # default-deny everywhere else
  grep -Eq 'hook input priority [0-9a-z]+; policy drop' "$f"
  grep -Eq 'hook forward priority [0-9a-z]+; policy drop' "$f"
  # the uplink side: replies only, and no ssh unless asked for
  grep -q 'ct state established,related accept' "$f"
  ! grep -q 'dport 22' "$f" || false
  # `nft -c` needs CAP_NET_ADMIN even to only check: run it as root, through passwordless sudo (CI), or skip.
  if ! command -v nft >/dev/null; then echo "nft not installed: skipped nft -c" >&3
  elif [ "$(id -u)" -eq 0 ]; then nft -c -f "$f"
  elif sudo -n true 2>/dev/null; then sudo -n nft -c -f "$f"
  else echo "not root and no passwordless sudo: skipped nft -c" >&3; fi
}

@test "ssh on the uplink only with --allow-ssh-uplink" {
  "$NET/masjid-net" setup small --allow-ssh-uplink >/dev/null
  grep -qx 'ALLOW_SSH_UPLINK=1' "$R/etc/masjid/net.conf"
  grep -q 'iifname != "wlan0" tcp dport 22 accept' "$R/etc/nftables.conf"
  # sticky: a re-run without the flag keeps it; --no-ssh-uplink turns it off
  "$NET/masjid-net" setup small >/dev/null
  grep -qx 'ALLOW_SSH_UPLINK=1' "$R/etc/masjid/net.conf"
  grep -q 'dport 22' "$R/etc/nftables.conf"
  "$NET/masjid-net" setup small --no-ssh-uplink >/dev/null
  grep -qx 'ALLOW_SSH_UPLINK=0' "$R/etc/masjid/net.conf"
  ! grep -q 'dport 22' "$R/etc/nftables.conf" || false
}

@test "setup warns when it ends with SSH off while the session is over ssh" {
  SSH_CONNECTION="192.0.2.50 50000 192.0.2.9 22" MASJID_AP_IPS=198.51.100.1 run "$NET/masjid-net" setup small
  [ "$status" -eq 0 ]
  [[ "$output" == *"SSH"*"--allow-ssh-uplink"* ]] || false
  SSH_CONNECTION="192.0.2.50 50000 192.0.2.9 22" MASJID_AP_IPS=198.51.100.1 run "$NET/masjid-net" setup small --allow-ssh-uplink
  [[ "$output" != *"uplink will be refused"* ]] || false
}

@test "the uplink keeps IPv6 neighbour discovery and DHCP renewals; the hotspot side gets neither" {
  "$NET/masjid-net" setup small >/dev/null
  f="$R/etc/nftables.conf"
  grep -qxF '    iifname != "wlan0" meta l4proto ipv6-icmp accept' "$f"
  grep -qxF '    iifname != "wlan0" udp sport 67 udp dport 68 accept' "$f"
  # no such rule without the != AP guard
  ! grep -E 'ipv6-icmp|sport 67' "$f" | grep -vF 'iifname != "wlan0"' | grep -q . || false
  # and none inside the hotspot chain
  ! sed -n '/chain hotspot {/,/^  }/p' "$f" | grep -qE 'ipv6-icmp|sport 67' || false
  "$NET/masjid-net" setup large >/dev/null
  grep -qxF '    iifname != "eth0" meta l4proto ipv6-icmp accept' "$R/etc/nftables.conf"
}

@test "dnsmasq must not become the hub's own resolver, and does not log DHCP chatter" {
  "$NET/masjid-net" setup small >/dev/null
  grep -qx 'DNSMASQ_EXCEPT="lo"' "$R/etc/default/dnsmasq"
  grep -qx 'quiet-dhcp' "$R/etc/dnsmasq.d/masjid.conf"
  before="$(cat "$R/etc/default/dnsmasq")"
  "$NET/masjid-net" setup small >/dev/null
  [ "$(cat "$R/etc/default/dnsmasq")" = "$before" ]
}

@test "a FIFO (or other non-file) at network.json is refused without hanging" {
  netjson '{"ssid":"Masjid Nur","password":null}'
  "$NET/masjid-net" setup small >/dev/null
  good="$(cat "$HOSTAPD")"
  rm "$R/var/lib/masjid/network.json"
  mkfifo "$R/var/lib/masjid/network.json"
  run timeout 20 "$NET/masjid-net" apply
  [ "$status" -eq 0 ]
  [ "$(cat "$HOSTAPD")" = "$good" ]
  # just over the cap is refused too, whatever the size the file claims
  rm "$R/var/lib/masjid/network.json"
  { printf '{"ssid":"x","password":null,"pad":"'; head -c 4200 /dev/zero | tr '\0' a; printf '"}'; } > "$R/var/lib/masjid/network.json"
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]
  [ "$(cat "$HOSTAPD")" = "$good" ]
}

@test "changing mode flushes the hotspot address from the previous interface" {
  run "$NET/masjid-net" setup small
  [[ "$output" != *"addr flush"* ]] || false
  run "$NET/masjid-net" setup large
  [[ "$output" == *"skipped: ip addr flush dev wlan0"* ]] || false
  run "$NET/masjid-net" setup small
  [[ "$output" == *"skipped: ip addr flush dev eth0"* ]] || false
  run "$NET/masjid-net" setup small
  [[ "$output" != *"addr flush"* ]] || false
}

@test "setup large warns when the uplink has no address yet" {
  MASJID_UPLINK_IPS="" run "$NET/masjid-net" setup large
  [ "$status" -eq 0 ]
  [[ "$output" == *"wlan0 has no IPv4 address"* ]] || false
  MASJID_UPLINK_IPS="192.0.2.77" run "$NET/masjid-net" setup large
  [[ "$output" != *"no IPv4 address"* ]] || false
}

@test "no nat or redirect to loopback in the ruleset" {
  "$NET/masjid-net" setup small --allow-ssh-uplink >/dev/null
  for f in "$R/etc/nftables.conf" "$NET/nftables.conf.in"; do
    ! grep -iE 'dnat|redirect|nat ' "$f" || false
    ! grep -F '127.0.0.1' "$f" || false
    ! grep -F '::1' "$f" || false
  done
  "$NET/masjid-net" setup large >/dev/null
  ! grep -iE 'dnat|redirect|127\.0\.0\.1|::1' "$R/etc/nftables.conf" || false
}

@test "forwarding is off" {
  "$NET/masjid-net" setup small >/dev/null
  s="$R/etc/sysctl.d/90-masjid-net.conf"
  grep -qx 'net.ipv4.ip_forward=0' "$s"
  grep -qx 'net.ipv6.conf.all.forwarding=0' "$s"
  grep -qx 'net.ipv6.conf.wlan0.disable_ipv6=1' "$s"
  ! grep -E 'forward[a-z_]*=1' "$s" || false
  # the chain too
  grep -Eq 'hook forward priority [0-9a-z]+; policy drop' "$R/etc/nftables.conf"
  ! grep -qE 'iifname.*oifname|ip forward|ct state.*forward' "$R/etc/nftables.conf" || false
}

@test "setup large has no hostapd and uses eth0 as AP" {
  run "$NET/masjid-net" setup large
  [ "$status" -eq 0 ]
  grep -qx 'MODE=large' "$R/etc/masjid/net.conf"
  grep -qx 'AP_IF=eth0' "$R/etc/masjid/net.conf"
  grep -qx 'UPLINK_IF=wlan0' "$R/etc/masjid/net.conf"
  [ ! -e "$HOSTAPD" ]
  ! grep -q hostapd "$T/systemctl.log" || false
  grep -qx 'interface=eth0' "$R/etc/dnsmasq.d/masjid.conf"
  grep -qx 'allow-interfaces=eth0' "$R/etc/avahi/avahi-daemon.conf"
  grep -q 'iifname "eth0" jump hotspot' "$R/etc/nftables.conf"
  grep -qx 'unmanaged-devices=interface-name:eth0' "$R/etc/NetworkManager/conf.d/90-masjid-ap.conf"
  # apply has nothing to do for a wired hotspot side
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]
  [ ! -e "$HOSTAPD" ]
}

@test "small uses wlan1 as the uplink when a USB adapter is present, otherwise eth0" {
  mkdir -p "$R/sys/class/net/wlan1"
  "$NET/masjid-net" setup small >/dev/null
  grep -qx 'UPLINK_IF=wlan1' "$R/etc/masjid/net.conf"
  rmdir "$R/sys/class/net/wlan1"
  "$NET/masjid-net" setup small >/dev/null
  grep -qx 'UPLINK_IF=eth0' "$R/etc/masjid/net.conf"
}

@test "password set enables WPA2, empty password is open" {
  netjson '{"ssid":"Masjid Al-Ikhlas","password":"sholat5waktu"}'
  "$NET/masjid-net" setup small >/dev/null
  grep -qx "ssid2=$(hex 'Masjid Al-Ikhlas')" "$HOSTAPD"
  grep -qx 'wpa=2' "$HOSTAPD"
  grep -qx 'wpa_key_mgmt=WPA-PSK' "$HOSTAPD"
  grep -qx 'rsn_pairwise=CCMP' "$HOSTAPD"
  grep -qx 'wpa_passphrase=sholat5waktu' "$HOSTAPD"
  for body in '{"ssid":"Masjid Al-Ikhlas","password":null}' '{"ssid":"Masjid Al-Ikhlas","password":""}'; do
    netjson "$body"
    run "$NET/masjid-net" apply
    [ "$status" -eq 0 ]
    ! grep -Eq '^(wpa|wpa_key_mgmt|rsn_pairwise|wpa_passphrase)=' "$HOSTAPD" || false
    grep -qx "ssid2=$(hex 'Masjid Al-Ikhlas')" "$HOSTAPD"
    netjson '{"ssid":"Masjid Al-Ikhlas","password":"sholat5waktu"}'
    "$NET/masjid-net" apply >/dev/null
    grep -qx 'wpa=2' "$HOSTAPD"
  done
}

@test "a password with quotes, backslashes and inner spaces is accepted and written verbatim" {
  netjson '{"ssid":"Masjid Nur","password":"ka\"ta\\ban 12&x"}'
  run "$NET/masjid-net" setup small
  [ "$status" -eq 0 ]
  grep -qxF 'wpa_passphrase=ka"ta\ban 12&x' "$HOSTAPD"
  [[ "$output" != *'ka"ta'* ]] || false
  netjson '{"ssid":"Masjid Nur","password":"ganti-sandi-77"}'
  "$NET/masjid-net" apply >/dev/null
  netjson '{"ssid":"Masjid Nur","password":"ka\"ta\\ban 12&x"}'
  run "$NET/masjid-net" apply
  grep -qxF 'wpa_passphrase=ka"ta\ban 12&x' "$HOSTAPD"
}

@test "a UTF-8 ssid is written as hex and cannot break out of the config line" {
  netjson '{"ssid":"Masjid ☕\nchannel=1","password":null}'
  run "$NET/masjid-net" setup small
  [ "$status" -eq 0 ]
  # newline in the SSID is a control character: refused, default SSID kept
  [ "$(grep -c '^channel=' "$HOSTAPD")" -eq 1 ]
  netjson '{"ssid":"Masjid ☕ Nur","password":null}'
  "$NET/masjid-net" apply >/dev/null
  grep -qx "ssid2=$(hex 'Masjid ☕ Nur')" "$HOSTAPD"
  [ "$(grep -c '^channel=' "$HOSTAPD")" -eq 1 ]
  grep -qE '^ssid2=[0-9a-f]+$' "$HOSTAPD"
}

@test "invalid network.json leaves the previous config in place" {
  netjson '{"ssid":"Masjid Nur","password":"abcdefgh12"}'
  "$NET/masjid-net" setup small >/dev/null
  good="$(cat "$HOSTAPD")"
  : > "$T/systemctl.log"
  long="$(printf 'a%.0s' $(seq 1 33))"
  bad=(
    'not json'
    '[]'
    '{"ssid":"","password":null}'
    '{"password":null}'
    '{"ssid":5,"password":null}'
    "{\"ssid\":\"$long\",\"password\":null}"
    '{"ssid":"ééééééééééééééééé","password":null}'
    '{"ssid":"bell\u0007","password":null}'
    '{"ssid":"del\u007f","password":null}'
    '{"ssid":"c1\u0085","password":null}'
    '{"ssid":"ok","password":"short"}'
    '{"ssid":"ok","password":"1234567890123456789012345678901234567890123456789012345678901234"}'
    '{"ssid":"ok","password":"pass\nword1"}'
    '{"ssid":"ok","password":" leadingspace1"}'
    '{"ssid":"ok","password":"trailingspace1 "}'
    '{"ssid":"ok","password":"pässword12"}'
    '{"ssid":"ok","password":12345678}'
  )
  for body in "${bad[@]}"; do
    netjson "$body"
    run "$NET/masjid-net" apply
    [ "$status" -eq 0 ]
    [ "$(cat "$HOSTAPD")" = "$good" ]
    [ ! -s "$T/systemctl.log" ]
    [[ "$output" != *abcdefgh12* ]] || false
  done
  # an oversize, a symlinked or an absent file are refused the same way
  head -c 100000 /dev/zero | tr '\0' ' ' > "$R/var/lib/masjid/network.json"
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]; [ "$(cat "$HOSTAPD")" = "$good" ]
  rm "$R/var/lib/masjid/network.json"
  echo '{"ssid":"Evil","password":null}' > "$T/evil.json"
  ln -s "$T/evil.json" "$R/var/lib/masjid/network.json"
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]; [ "$(cat "$HOSTAPD")" = "$good" ]
  rm "$R/var/lib/masjid/network.json"
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]; [ "$(cat "$HOSTAPD")" = "$good" ]
  [ ! -s "$T/systemctl.log" ]
}

@test "apply restarts hostapd only when the file changed" {
  netjson '{"ssid":"Masjid Nur","password":null}'
  "$NET/masjid-net" setup small >/dev/null
  : > "$T/systemctl.log"
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]
  [ ! -s "$T/systemctl.log" ]
  netjson '{"ssid":"Masjid Baru","password":null}'
  run "$NET/masjid-net" apply
  [ "$status" -eq 0 ]
  [ "$(cat "$T/systemctl.log")" = "restart hostapd.service" ]
  grep -qx "ssid2=$(hex 'Masjid Baru')" "$HOSTAPD"
  : > "$T/systemctl.log"
  run "$NET/masjid-net" apply
  [ ! -s "$T/systemctl.log" ]
  # the old file is never left half-written next to the config
  [ -z "$(ls "$R/etc/hostapd" | grep -v '^hostapd.conf$')" ]
}

@test "status never prints the password" {
  netjson '{"ssid":"Masjid Nur","password":"rahasia-banget-1"}'
  "$NET/masjid-net" setup small >/dev/null
  run "$NET/masjid-net" status
  [ "$status" -eq 0 ]
  [[ "$output" != *rahasia-banget-1* ]] || false
  [[ "$output" == *"mode: small"* ]] || false
  [[ "$output" == *"hotspot interface: wlan0"* ]] || false
  [[ "$output" == *"uplink interface: eth0"* ]] || false
  [[ "$output" == *"ssid: Masjid Nur"* ]] || false
  [[ "$output" == *"hostapd: active"* ]] || false
  [[ "$output" == *"dnsmasq: active"* ]] || false
  [[ "$output" == *"WPA2"* ]] || false
  SHIM_INACTIVE=1 run "$NET/masjid-net" status
  [[ "$output" == *"hostapd: inactive"* ]] || false
  # also when setup output itself is captured
  run "$NET/masjid-net" setup small
  [[ "$output" != *rahasia-banget-1* ]] || false
  run "$NET/masjid-net" apply
  [[ "$output" != *rahasia-banget-1* ]] || false
}

@test "dry-run changes nothing" {
  before="$(snapshot)"
  run "$NET/masjid-net" setup small --dry-run
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ]
  [ ! -s "$T/systemctl.log" ]
  [[ "$output" == *"[dry-run]"* ]] || false
  run "$NET/masjid-net" setup large --allow-ssh-uplink --dry-run
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ]
  netjson '{"ssid":"Masjid Nur","password":null}'
  "$NET/masjid-net" setup small >/dev/null
  netjson '{"ssid":"Masjid Baru","password":null}'
  before="$(snapshot)"; cfg="$(cat "$HOSTAPD")"; : > "$T/systemctl.log"
  run "$NET/masjid-net" apply --dry-run
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ] && [ "$(cat "$HOSTAPD")" = "$cfg" ] && [ ! -s "$T/systemctl.log" ]
}

@test "setup is idempotent and arguments are validated" {
  "$NET/masjid-net" setup small >/dev/null
  before="$(snapshot)"; cfg="$(cat "$HOSTAPD")"
  run "$NET/masjid-net" setup small
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ] && [ "$(cat "$HOSTAPD")" = "$cfg" ]
  for args in "setup" "setup medium" "setup small --channel" "setup small --channel x" "setup small --bogus" "bogus"; do
    run "$NET/masjid-net" $args
    [ "$status" -ne 0 ]
  done
}

@test "units: path watches network.json and the service is a hardened root oneshot" {
  p="$HUB/systemd/masjid-net.path"
  grep -qx 'PathChanged=/var/lib/masjid/network.json' "$p"
  grep -qx 'Unit=masjid-net.service' "$p"
  grep -qx 'WantedBy=multi-user.target' "$p"
  s="$HUB/systemd/masjid-net.service"
  grep -qx 'Type=oneshot' "$s"
  grep -qx 'ExecStart=/usr/local/bin/masjid-net apply' "$s"
  grep -qx 'NoNewPrivileges=yes' "$s"
  grep -qx 'TimeoutStartSec=30' "$s"
  grep -qx 'ReadWritePaths=-/etc/hostapd' "$s"
  grep -qx 'PrivateTmp=yes' "$s"
  ! grep -q '^User=' "$s" || false
}

@test "setup refuses to cut off an ssh session that arrives over the hotspot interface" {
  MASJID_AP_IPS="192.0.2.9" SSH_CONNECTION="192.0.2.50 50000 192.0.2.9 22" run "$NET/masjid-net" setup small
  [ "$status" -ne 0 ]
  [[ "$output" == *"--force"* ]] || false
  [ ! -e "$HOSTAPD" ]
  MASJID_AP_IPS="192.0.2.9" SSH_CONNECTION="192.0.2.50 50000 192.0.2.9 22" run "$NET/masjid-net" setup small --force
  [ "$status" -eq 0 ]
}

@test "masjid-net is syntactically valid (and shellcheck-clean when available)" {
  bash -n "$NET/masjid-net"
  if command -v shellcheck >/dev/null; then shellcheck "$NET/masjid-net"; fi
}
