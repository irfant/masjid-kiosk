#!/usr/bin/env bash
# Turns the hub's Wi-Fi (wlan0) into a TEST-ONLY hotspot: WPA2, 2.4 GHz ch 6, client isolation,
# DHCP 192.168.50.20-200, hub at 192.168.50.1. Idempotent. Run on the hub.
#
#   sudo ./setup-test-ap.sh [--passphrase <8-63 chars>]    install / update
#   ./setup-test-ap.sh --dry-run                           print what would be done; no root needed
#   sudo ./setup-test-ap.sh --force            skip the "am I connected over wlan0" safety check
#   sudo ./setup-test-ap.sh --remove                       stop and undo (give wlan0 back to NetworkManager)
#
# The passphrase is, in order: --passphrase, the one already installed, or a freshly generated one
# (printed once, also kept in /etc/hostapd/hostapd.conf). The hub's Ethernet is untouched: the laptop
# that runs loadtest.mjs stays connected over it.
#
# Test hook: MASJID_ROOT=<dir> stages files under <dir> and skips apt/systemctl (see lib.sh).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT=setup-test-ap.sh
DRY=0
REMOVE=0
FORCE=0
PASS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --remove) REMOVE=1 ;;
    --force) FORCE=1 ;;
    --passphrase) PASS="${2:-}"; [ -n "$PASS" ] || { echo "setup-test-ap.sh: --passphrase needs a value" >&2; exit 1; }; shift ;;
    -h | --help) sed -n '2,14p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "setup-test-ap.sh: unknown argument: $1 (try --dry-run)" >&2; exit 1 ;;
  esac
  shift
done
# shellcheck source=../lib.sh
. "$HERE/../lib.sh"
need_root

# Taking wlan0 over cuts off an SSH session that arrives through it. Refuse unless --force.
if [ "$FORCE" = 0 ] && [ -n "${SSH_CONNECTION:-}" ]; then
  server_ip="$(printf '%s' "$SSH_CONNECTION" | awk '{print $3}')"
  wlan_ips="$(ip -o -4 addr show dev wlan0 2>/dev/null | awk '{sub(/\/.*/, "", $4); print $4}' || true)"
  [ -n "${MASJID_WLAN_IPS:-}" ] && wlan_ips="$MASJID_WLAN_IPS" # test hook
  for ip4 in $wlan_ips; do
    [ "$ip4" = "$server_ip" ] && die "this SSH session ($SSH_CONNECTION) is connected through wlan0 ($ip4); setting up the hotspot would cut it off. Reconnect over Ethernet, or re-run with --force."
  done
fi

HOSTAPD_CONF=/etc/hostapd/hostapd.conf
DNSMASQ_CONF=/etc/dnsmasq.d/masjid-test.conf
NM_CONF=/etc/NetworkManager/conf.d/90-masjid-test-ap.conf
NET_UNIT=/etc/systemd/system/masjid-test-ap-net.service
DROPIN=/etc/systemd/system/hostapd.service.d/masjid-test-ap.conf

if [ "$REMOVE" = 1 ]; then
  sys systemctl disable --now hostapd.service dnsmasq.service masjid-test-ap-net.service
  for f in "$DNSMASQ_CONF" "$NM_CONF" "$NET_UNIT" "$DROPIN"; do
    if [ -e "$ROOT$f" ]; then act "remove $f"; [ "$DRY" = 1 ] || rm -f "$ROOT$f"; fi
  done
  sys systemctl daemon-reload
  sys systemctl reload NetworkManager.service || true
  echo "Test hotspot removed. $HOSTAPD_CONF was left in place."
  exit 0
fi

# --- passphrase -------------------------------------------------------------------------------
GENERATED=0
if [ -z "$PASS" ] && [ -f "$ROOT$HOSTAPD_CONF" ]; then
  PASS="$(sed -n 's/^wpa_passphrase=//p' "$ROOT$HOSTAPD_CONF" | head -n1)"
  [ "$PASS" = "@PASSPHRASE@" ] && PASS=""
fi
if [ -z "$PASS" ]; then
  GENERATED=1
  if [ "$DRY" = 1 ]; then PASS="<generated>"; else PASS="$(LC_ALL=C tr -dc 'a-km-zA-HJ-NP-Z2-9' < /dev/urandom | head -c 12 || true)"; fi
fi
if [ "$DRY" = 0 ] && { [ "${#PASS}" -lt 8 ] || [ "${#PASS}" -gt 63 ]; }; then die "WPA2 passphrase must be 8-63 characters"; fi
case "$PASS" in *[\&\\\|/]*) die "passphrase must not contain & \\ | /" ;; esac

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
sed "s|@PASSPHRASE@|$PASS|" "$HERE/hostapd.conf" > "$TMP/hostapd.conf"

# --- packages ---------------------------------------------------------------------------------
export DEBIAN_FRONTEND=noninteractive
sys apt-get update || die "apt-get update failed: check the network connection, then re-run"
sys apt-get install -y hostapd dnsmasq rfkill iproute2

# --- files ------------------------------------------------------------------------------------
put "$TMP/hostapd.conf" "$HOSTAPD_CONF" 0600
put "$HERE/dnsmasq-masjid-test.conf" "$DNSMASQ_CONF"
put "$HERE/nm-unmanaged.conf" "$NM_CONF"
put "$HERE/masjid-test-ap-net.service" "$NET_UNIT"
put "$HERE/hostapd-dropin.conf" "$DROPIN"
# Debian's hostapd.service reads DAEMON_CONF from here.
if [ -f "$ROOT/etc/default/hostapd" ] && grep -q "^DAEMON_CONF=\"$HOSTAPD_CONF\"" "$ROOT/etc/default/hostapd"; then
  echo "unchanged: /etc/default/hostapd"
else
  act "write /etc/default/hostapd (DAEMON_CONF=$HOSTAPD_CONF)"
  if [ "$DRY" = 0 ]; then
    mkdir -p "$ROOT/etc/default"
    printf '# Managed by setup-test-ap.sh\nDAEMON_CONF="%s"\n' "$HOSTAPD_CONF" > "$ROOT/etc/default/hostapd"
  fi
fi

# --- services ---------------------------------------------------------------------------------
sys systemctl daemon-reload
sys systemctl reload NetworkManager.service || true
sys systemctl unmask hostapd.service
sys systemctl enable masjid-test-ap-net.service hostapd.service dnsmasq.service
sys systemctl restart masjid-test-ap-net.service
sys systemctl restart hostapd.service
sys systemctl restart dnsmasq.service

if [ "$GENERATED" = 1 ] && [ "$DRY" = 0 ]; then echo "Generated Wi-Fi passphrase (also in $HOSTAPD_CONF): $PASS"; fi
echo "Done. Test network: SSID MasjidTest, hub at http://192.168.50.1 (2.4 GHz ch 6, clients isolated)."
