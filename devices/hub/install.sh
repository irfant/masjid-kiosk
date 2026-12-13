#!/usr/bin/env bash
# Turns a fresh Raspberry Pi OS Lite 64-bit (Bookworm) into a masjid hub. Idempotent.
#
#   sudo ./install.sh                         install / update
#   sudo ./install.sh --timezone Asia/Makassar  mosque timezone (IANA; default Asia/Jakarta)
#   ./install.sh --dry-run                    print what would be done; changes nothing, needs no root
#
# Build first (in this order; the Quran data must exist before the phone build, or the reader says "not installed"):
#   corepack pnpm@9.15.0 --filter @masjid/quran run fetch
#   corepack pnpm@9.15.0 --filter @masjid/quran run build:data
#   corepack pnpm@9.15.0 -r build        (apps/hub-agent/dist, apps/screen/dist and apps/phone/dist)
#
# Test hooks (used by devices/hub/test): MASJID_ROOT=<dir> prefixes every target path and, since
# that is not a real system, skips apt/systemctl/useradd/chown (file operations still run, inside
# that directory). MASJID_AGENT_SRC / MASJID_SCREEN_SRC / MASJID_PHONE_SRC override the build output locations.
# MASJID_ZONEINFO overrides the zoneinfo directory used to validate --timezone.
set -euo pipefail
# Bracket ranges below ([A-Za-z0-9_+-]) must mean ASCII, whatever locale sudo hands us.
export LC_ALL=C

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
ROOT="${MASJID_ROOT:-}"
AGENT_SRC="${MASJID_AGENT_SRC:-$REPO/apps/hub-agent/dist}"
SCREEN_SRC="${MASJID_SCREEN_SRC:-$REPO/apps/screen/dist}"
PHONE_SRC="${MASJID_PHONE_SRC:-$REPO/apps/phone/dist}"
OVERLAY='dtoverlay=i2c-rtc,ds3231'
DRY=0
AGENT_CHANGED=0
TIMEZONE=Asia/Jakarta
ZONEINFO="${MASJID_ZONEINFO:-/usr/share/zoneinfo}"

die() { echo "install.sh: $*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --timezone) [ $# -ge 2 ] || die "--timezone needs a value, e.g. --timezone Asia/Makassar"; TIMEZONE="$2"; shift ;;
    --timezone=*) TIMEZONE="${1#--timezone=}" ;;
    -h | --help) sed -n '2,15p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) die "unknown argument: $1 (try --dry-run)" ;;
  esac
  shift
done
# An IANA name such as Asia/Jakarta: no dots, so nothing outside the zoneinfo tree can match.
if ! [[ "$TIMEZONE" =~ ^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$ ]] || [ ! -f "$ZONEINFO/$TIMEZONE" ]; then
  die "unknown timezone: '$TIMEZONE' (expected an IANA name under $ZONEINFO, e.g. Asia/Jakarta, Asia/Makassar, Asia/Jayapura)"
fi

# --- output helpers ---------------------------------------------------------------------------
# act: announce a file-level change. sys: run (or announce) a system command.
act() { if [ "$DRY" = 1 ]; then echo "[dry-run] would $*"; else echo "==> $*"; fi; }
sys() {
  if [ "$DRY" = 1 ]; then
    echo "[dry-run] would run: $*"
  elif [ -n "$ROOT" ]; then
    echo "[staging] skipped: $*"
  else
    echo "==> $*"
    "$@"
  fi
}
real_system() { [ -z "$ROOT" ] && [ "$DRY" = 0 ]; }

# --- file helpers (all targets live under $ROOT) ----------------------------------------------
# put SRC DST [MODE]: copy a file only when it differs.
put() {
  local src="$1" dst="$ROOT$2" mode="${3:-0644}"
  if [ -f "$dst" ] && cmp -s "$src" "$dst"; then
    echo "unchanged: $2"
    return 0
  fi
  act "install $2"
  [ "$DRY" = 1 ] && return 0
  mkdir -p "$(dirname "$dst")"
  cp "$src" "$dst.new"
  chmod "$mode" "$dst.new"
  mv -f "$dst.new" "$dst"
}

# put_dir SRC DST: make DST an exact copy of SRC. Sets CHANGED=1 when it had to change.
put_dir() {
  local src="$1" dst="$ROOT$2"
  CHANGED=0
  if [ ! -f "$src/$3" ]; then
    if [ "$DRY" = 1 ]; then
      echo "[dry-run] warning: $src/$3 not found; build it before a real install"
      return 0
    fi
    die "$src/$3 not found; build first (corepack pnpm@9.15.0 -r build)"
  fi
  if [ -d "$dst" ] && diff -rq "$src" "$dst" >/dev/null 2>&1; then
    echo "unchanged: $2"
    return 0
  fi
  CHANGED=1
  act "copy $src -> $2"
  [ "$DRY" = 1 ] && return 0
  mkdir -p "$(dirname "$dst")"
  rm -rf "$dst.new"
  cp -R "$src" "$dst.new"
  rm -rf "$dst"
  mv "$dst.new" "$dst"
}

make_dir() {
  local d="$ROOT$1"
  if [ -d "$d" ]; then return 0; fi
  act "create directory $1"
  [ "$DRY" = 1 ] || mkdir -p "$d"
}

# --- preflight --------------------------------------------------------------------------------
if real_system; then
  [ "$(id -u)" = 0 ] || die "must run as root (sudo ./install.sh); use --dry-run to preview"
  command -v apt-get >/dev/null || die "apt-get not found: this installer targets Raspberry Pi OS / Debian"
fi

RENDERER=cog
if [ -f "$ROOT/etc/masjid/renderer" ] && grep -qi chromium "$ROOT/etc/masjid/renderer"; then
  RENDERER=chromium
fi
echo "Masjid hub install (renderer: $RENDERER)${ROOT:+, staging root: $ROOT}"

# --- packages ---------------------------------------------------------------------------------
# util-linux-extra provides hwclock on Bookworm (used by the RTC load/save units).
# hostapd dnsmasq nftables avahi-daemon rfkill iproute2: the mosque hotspot (devices/hub/net); they stay
# disabled until `sudo masjid-net setup small|large` runs.
PKGS="cage cog zram-tools i2c-tools util-linux-extra curl ca-certificates"
PKGS="$PKGS hostapd dnsmasq nftables avahi-daemon rfkill iproute2"
[ "$RENDERER" = chromium ] && PKGS="$PKGS chromium"
export DEBIAN_FRONTEND=noninteractive
sys apt-get update || die "apt-get update failed: check the network connection and apt sources, then re-run"
# shellcheck disable=SC2086 # word-splitting the package list is intended
sys apt-get install -y $PKGS

node_ok() {
  local v
  command -v node >/dev/null || return 1
  v="$(node -v 2>/dev/null)" || return 1
  v="${v#v}"
  [ "${v%%.*}" -ge 22 ] 2>/dev/null
}
if real_system && node_ok; then
  echo "Node $(node -v) already installed"
else
  # NodeSource's own installer adds its apt repo and key; piping avoids a predictable temp file.
  sys bash -c 'set -o pipefail; curl -fsSL https://deb.nodesource.com/setup_22.x | bash -'
  sys apt-get install -y nodejs
fi
# A failed NodeSource step must not silently leave Debian's older Node in place.
# Only meaningful on the device itself; MASJID_CHECK_NODE=1 is a test hook to force it when staged.
if real_system || { [ "$DRY" = 0 ] && [ -n "${MASJID_CHECK_NODE:-}" ]; }; then
  node_ok || die "Node.js >= 22 is required but found: $(node -v 2>/dev/null || echo none). NodeSource setup or install failed."
fi

# --- DS3231 RTC: enable the overlay, drop fake-hwclock so a dead RTC is not masked -------------
CONFIG_TXT="/boot/firmware/config.txt"
# Pre-Bookworm images keep it in /boot.
if [ ! -f "$ROOT$CONFIG_TXT" ] && [ -f "$ROOT/boot/config.txt" ]; then CONFIG_TXT="/boot/config.txt"; fi
if [ ! -f "$ROOT$CONFIG_TXT" ]; then
  if real_system; then die "$CONFIG_TXT not found: is this a Raspberry Pi?"; fi
  echo "warning: $CONFIG_TXT not found; skipping the DS3231 overlay"
elif grep -Eq "^[[:space:]]*${OVERLAY}([,[:space:]]|\$)" "$ROOT$CONFIG_TXT"; then
  echo "unchanged: $CONFIG_TXT (DS3231 overlay already present)"
else
  act "append $OVERLAY to $CONFIG_TXT"
  if [ "$DRY" = 0 ]; then
    # A file with no trailing newline would otherwise glue the overlay onto its last line.
    [ -z "$(tail -c1 "$ROOT$CONFIG_TXT")" ] || echo >> "$ROOT$CONFIG_TXT"
    # Do not leave it trapped in a model-specific section such as [pi5].
    last_section="$(grep -E '^\[.*\]' "$ROOT$CONFIG_TXT" | tail -n1 || true)"
    if [ -n "$last_section" ] && [ "$last_section" != "[all]" ]; then echo "[all]" >> "$ROOT$CONFIG_TXT"; fi
    echo "$OVERLAY" >> "$ROOT$CONFIG_TXT"
  fi
fi

if real_system && ! { command -v dpkg >/dev/null && dpkg -s fake-hwclock >/dev/null 2>&1; }; then
  echo "unchanged: fake-hwclock not installed"
else
  sys systemctl disable --now fake-hwclock.service
  sys apt-get purge -y fake-hwclock
fi

# --- users and directories --------------------------------------------------------------------
if real_system && id masjid >/dev/null 2>&1; then :; else
  sys useradd --system --home-dir /var/lib/masjid --no-create-home --shell /usr/sbin/nologin masjid
fi
if real_system && id kiosk >/dev/null 2>&1; then :; else
  sys useradd --create-home --shell /bin/bash kiosk
fi
for grp in video render input; do
  if ! real_system || getent group "$grp" >/dev/null; then sys usermod -aG "$grp" kiosk; fi
done

make_dir /opt/masjid
make_dir /opt/masjid/bin
make_dir /opt/masjid/net
make_dir /var/lib/masjid
make_dir /var/lib/masjid/media
make_dir /var/lib/masjid/quran-audio
make_dir /var/log/masjid
make_dir /etc/masjid
sys chown -R masjid:masjid /var/lib/masjid /var/log/masjid

# --- application files ------------------------------------------------------------------------
put_dir "$AGENT_SRC" /opt/masjid/agent main.js
[ "$CHANGED" = 1 ] && AGENT_CHANGED=1
put_dir "$SCREEN_SRC" /opt/masjid/screen index.html
# The phone page (served at /m/ from MASJID_PHONE_DIR, set in masjid-agent.service); the agent creates its recitation folder itself.
if [ ! -f "$PHONE_SRC/quran/index.json" ]; then
  echo "warning: $PHONE_SRC/quran/index.json is missing; the Quran reader will say not installed." >&2
  echo "         Run the @masjid/quran fetch and build:data steps (see the header of this script), then build and re-run." >&2
fi
put_dir "$PHONE_SRC" /opt/masjid/phone index.html
for bin in masjid-renderer-restart masjid-rtc-load masjid-rtc-save; do
  put "$HERE/bin/$bin" "/opt/masjid/bin/$bin" 0755
done
# The recitation download tool: `sudo masjid-quran-audio fetch` (dist/quran-audio.js is part of the agent copy above).
put "$HERE/bin/masjid-quran-audio" /usr/local/bin/masjid-quran-audio 0755
# The hotspot helper and its templates; `sudo masjid-net setup small|large` turns the hotspot on.
put "$HERE/net/masjid-net" /usr/local/bin/masjid-net 0755
for tpl in "$HERE"/net/*; do
  [ "$(basename "$tpl")" = masjid-net ] || put "$tpl" "/opt/masjid/net/$(basename "$tpl")"
done
# Seed the renderer choice only if the operator has not made one.
[ -f "$ROOT/etc/masjid/renderer" ] || put "$HERE/config/renderer" /etc/masjid/renderer

# --- systemd ----------------------------------------------------------------------------------
UNITS="masjid-agent.service masjid-kiosk.service masjid-renderer-restart.service masjid-renderer-restart.timer"
UNITS="$UNITS masjid-rtc-load.service masjid-rtc-save.service masjid-rtc-save.timer"
UNITS="$UNITS masjid-net.path masjid-net.service"
for unit in $UNITS; do
  put "$HERE/systemd/$unit" "/etc/systemd/system/$unit"
done
DROPIN=/etc/systemd/system/masjid-kiosk.service.d/renderer.conf
if [ "$RENDERER" = chromium ]; then
  put "$HERE/config/kiosk-chromium.conf" "$DROPIN"
elif [ -f "$ROOT$DROPIN" ]; then
  act "remove $DROPIN"
  [ "$DRY" = 1 ] || rm -f "$ROOT$DROPIN"
fi
put "$HERE/config/10-masjid-watchdog.conf" /etc/systemd/system.conf.d/10-masjid-watchdog.conf
put "$HERE/config/zramswap" /etc/default/zramswap

# The packages above start dnsmasq (default config, every interface) and hostapd. Until `masjid-net setup` has run, keep the hotspot parts off.
if [ ! -f "$ROOT/etc/masjid/net.conf" ]; then
  # One call per unit: hostapd is masked on Debian, and that failure must not hide dnsmasq's.
  # avahi is left alone (the hub may already be known as <hostname>.local on the LAN).
  sys systemctl disable --now dnsmasq.service || true
  sys systemctl disable --now hostapd.service || true
fi

# Device clock in the mosque's zone: the TV computes in the snapshot's zone anyway, but the setup
# screen (no snapshot yet), logs and the 01:00 renderer restart use the system zone.
sys timedatectl set-timezone "$TIMEZONE"

sys systemctl daemon-reload
sys systemctl daemon-reexec
sys systemctl set-default graphical.target
sys systemctl enable masjid-rtc-load.service masjid-agent.service masjid-kiosk.service masjid-renderer-restart.timer masjid-rtc-save.timer
sys systemctl restart zramswap.service
sys systemctl start masjid-renderer-restart.timer masjid-rtc-save.timer
if [ "$AGENT_CHANGED" = 1 ]; then sys systemctl restart masjid-agent.service; else sys systemctl start masjid-agent.service; fi

echo "Done. Reboot to start the TV: sudo reboot"
[ -f "$ROOT/etc/masjid/net.conf" ] || echo "The phone hotspot is not on yet: sudo masjid-net setup small   (or: large, with an external access point on eth0)"
