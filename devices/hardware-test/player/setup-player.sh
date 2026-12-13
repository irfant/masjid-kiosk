#!/usr/bin/env bash
# Prepares a Raspberry Pi Zero 2 W (Raspberry Pi OS Lite 64-bit) as a screen player for the soak test:
# cage + cog showing http://<hub>/tv?screen=women, restarted by systemd if it dies, zram swap,
# a 01:00 renderer restart (the same schedule as the hub) and memlog.sh. Idempotent.
#
#   sudo ./setup-player.sh --hub 192.168.50.1       install / update
#   ./setup-player.sh --hub 192.168.50.1 --dry-run  print what would be done; no root needed
#
# Reuses the hub's zram, watchdog and nightly-timer files from devices/hub. Re-running with a
# different --hub rewrites the kiosk unit and restarts the kiosk.
# Test hook: MASJID_ROOT=<dir> stages files under <dir> and skips apt/systemctl/useradd (see lib.sh).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HT="$(cd "$HERE/.." && pwd)"
HUBDIR="$(cd "$HERE/../../hub" && pwd)"
SCRIPT=setup-player.sh
DRY=0
HUB="${MASJID_HUB:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --hub) HUB="${2:-}"; shift ;;
    -h | --help) sed -n '2,11p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "setup-player.sh: unknown argument: $1 (try --dry-run)" >&2; exit 1 ;;
  esac
  shift
done
# shellcheck source=../lib.sh
. "$HT/lib.sh"
[ -n "$HUB" ] || die "--hub <host[:port]> is required, e.g. --hub 192.168.50.1"
case "$HUB" in *[!A-Za-z0-9.:_-]*) die "--hub must be a host name or IP address (optionally :port), got: $HUB" ;; esac
need_root

PKGS="cage cog zram-tools curl ca-certificates"
export DEBIAN_FRONTEND=noninteractive
sys apt-get update || die "apt-get update failed: check the network connection, then re-run"
# shellcheck disable=SC2086 # word-splitting the package list is intended
sys apt-get install -y $PKGS

if real_system && id kiosk >/dev/null 2>&1; then :; else
  sys useradd --create-home --shell /bin/bash kiosk
fi
for grp in video render input; do
  if ! real_system || getent group "$grp" >/dev/null; then sys usermod -aG "$grp" kiosk; fi
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
sed "s|@HUB@|$HUB|g" "$HERE/masjid-kiosk.service" > "$TMP/masjid-kiosk.service"
KIOSK_UNIT=/etc/systemd/system/masjid-kiosk.service
KIOSK_CHANGED=0
if ! { [ -f "$ROOT$KIOSK_UNIT" ] && cmp -s "$TMP/masjid-kiosk.service" "$ROOT$KIOSK_UNIT"; }; then KIOSK_CHANGED=1; fi
put "$TMP/masjid-kiosk.service" "$KIOSK_UNIT"
put "$HERE/masjid-renderer-restart.service" /etc/systemd/system/masjid-renderer-restart.service
put "$HUBDIR/systemd/masjid-renderer-restart.timer" /etc/systemd/system/masjid-renderer-restart.timer
put "$HUBDIR/config/10-masjid-watchdog.conf" /etc/systemd/system.conf.d/10-masjid-watchdog.conf
put "$HUBDIR/config/zramswap" /etc/default/zramswap

install_memlog "$HT"

sys systemctl daemon-reload
sys systemctl daemon-reexec
sys systemctl set-default graphical.target
sys systemctl enable masjid-kiosk.service masjid-renderer-restart.timer
sys systemctl restart zramswap.service
sys systemctl start masjid-renderer-restart.timer
if [ "$KIOSK_CHANGED" = 1 ]; then sys systemctl restart masjid-kiosk.service; fi

echo "Done. Player shows http://$HUB/tv?screen=women. Reboot to start it: sudo reboot"
