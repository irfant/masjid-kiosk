#!/usr/bin/env bash
# Installs memlog.sh and its timer (hub: run after devices/hub/install.sh; the player's
# setup-player.sh does this itself). Idempotent.
#   sudo ./install-memlog.sh | ./install-memlog.sh --dry-run
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT=install-memlog.sh
DRY=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    -h | --help) sed -n '2,4p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "install-memlog.sh: unknown argument: $arg (try --dry-run)" >&2; exit 1 ;;
  esac
done
# shellcheck source=lib.sh
. "$HERE/lib.sh"
need_root
install_memlog "$HERE"
echo "Done. Samples go to /var/log/masjid/mem.csv every minute."
