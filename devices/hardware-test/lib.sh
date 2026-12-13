# Shared helpers for the hardware-test setup scripts (sourced, not run). Same conventions as
# devices/hub/install.sh: --dry-run prints and changes nothing; MASJID_ROOT=<dir> is a test hook that
# prefixes every target path and skips apt/systemctl/useradd/chown (file operations still run in <dir>).
# The caller sets SCRIPT (its own name, for messages) and DRY=0|1 before using act/sys/put.
ROOT="${MASJID_ROOT:-}"

die() { echo "${SCRIPT:-script}: $*" >&2; exit 1; }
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

# need_root: real runs on the device must be root and on Debian/Raspberry Pi OS.
need_root() {
  if real_system; then
    [ "$(id -u)" = 0 ] || die "must run as root (sudo $0); use --dry-run to preview"
    command -v apt-get >/dev/null || die "apt-get not found: this targets Raspberry Pi OS / Debian"
  fi
}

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

make_dir() {
  local d="$ROOT$1"
  [ -d "$d" ] && return 0
  act "create directory $1"
  [ "$DRY" = 1 ] || mkdir -p "$d"
}

# install_memlog: memlog.sh + its systemd timer (one sample per minute, appended to /var/log/masjid/mem.csv).
install_memlog() {
  local here="$1"
  make_dir /opt/masjid/bin
  make_dir /var/log/masjid
  put "$here/memlog.sh" /opt/masjid/bin/masjid-memlog 0755
  put "$here/systemd/masjid-memlog.service" /etc/systemd/system/masjid-memlog.service
  put "$here/systemd/masjid-memlog.timer" /etc/systemd/system/masjid-memlog.timer
  sys systemctl daemon-reload
  sys systemctl enable masjid-memlog.timer
  sys systemctl start masjid-memlog.timer
}
