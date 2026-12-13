#!/usr/bin/env bash
# Generates the load-test media into fixtures/media/generated/ (git-ignored; never commit it):
#   sample.mp3  64 kbps mono, 30 minutes, quiet tone  (the "audio" in loadtest.mjs)
#   sample.mp4  30 s, 1280x720 H.264 test pattern at about 1 Mbps (a stand-in for a video slide)
# Needs ffmpeg with libmp3lame and libx264. Safe to re-run: existing files are kept unless --force.
#   ./make-sample-media.sh [--force] [--out <dir>]
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$HERE/../../fixtures/media/generated"
FORCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --force) FORCE=1 ;;
    --out) OUT="${2:?--out needs a directory}"; shift ;;
    -h | --help) sed -n '2,7p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "make-sample-media.sh: unknown argument: $1" >&2; exit 1 ;;
  esac
  shift
done
command -v ffmpeg >/dev/null || { echo "make-sample-media.sh: ffmpeg not found (brew install ffmpeg / apt install ffmpeg)" >&2; exit 1; }
mkdir -p "$OUT"

gen() { # gen <file> <ffmpeg args...>
  local f="$OUT/$1"; shift
  if [ -s "$f" ] && [ "$FORCE" = 0 ]; then echo "exists: $f"; return 0; fi
  ffmpeg -hide_banner -loglevel error -y "$@" "$f.part.${f##*.}"
  mv -f "$f.part.${f##*.}" "$f"
  echo "wrote: $f ($(wc -c < "$f" | tr -d ' ') bytes)"
}

# CBR so the file is exactly 64 kbps (8000 B/s): the real-time pacing in loadtest.mjs relies on it.
gen sample.mp3 -f lavfi -i "sine=frequency=220:sample_rate=22050:duration=1800" -af volume=0.05 \
  -ac 1 -c:a libmp3lame -b:a 64k -abr 0
gen sample.mp4 -f lavfi -i "testsrc2=size=1280x720:rate=25:duration=30" \
  -c:v libx264 -preset veryfast -b:v 1M -maxrate 1M -bufsize 2M -pix_fmt yuv420p -movflags +faststart -an
