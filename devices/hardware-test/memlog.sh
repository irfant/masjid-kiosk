#!/usr/bin/env bash
# Appends ONE line to /var/log/masjid/mem.csv. Run once a minute by masjid-memlog.timer (see
# systemd/ and install-memlog.sh). Works on the hub and on the player.
#
#   ts, MemAvailable_kB, agent_rss_kB, renderer_rss_kB, swap_used_kB, cpu_temp_c, oom
#
# - ts: local time with UTC offset (analyse.mjs reads the local hour to find the 01:00 restart).
# - agent_rss_kB: main PID of masjid-agent.service; 0 where there is no agent (the player).
# - renderer_rss_kB: sum of RSS of every renderer process (cog, WPE*Process, chromium).
# - oom: kernel "Out of memory" / "oom-kill" log lines seen since the previous line (the kernel
#   prints about two lines per kill; analyse.mjs only cares whether the total is above 0).
# Why a timer and not a loop: systemd restarts nothing and loses nothing if one sample fails, a
# crashed shell cannot end the soak silently, and the sampler itself holds no memory between runs.
#
# Test hooks: MEMLOG_OUT, MEMLOG_STATE, MEMLOG_MEMINFO, MEMLOG_THERMAL; ps/systemctl/journalctl/dmesg
# are looked up on PATH so they can be stubbed.
set -u

OUT="${MEMLOG_OUT:-/var/log/masjid/mem.csv}"
STATE="${MEMLOG_STATE:-/var/lib/masjid-memlog/oom.state}"
MEMINFO="${MEMLOG_MEMINFO:-/proc/meminfo}"
THERMAL="${MEMLOG_THERMAL:-/sys/class/thermal/thermal_zone0/temp}"
BOOT_ID_FILE="${MEMLOG_BOOT_ID:-/proc/sys/kernel/random/boot_id}"
HEADER='ts,MemAvailable_kB,agent_rss_kB,renderer_rss_kB,swap_used_kB,cpu_temp_c,oom'

ts="$(date +%Y-%m-%dT%H:%M:%S%z)"

avail="$(awk '/^MemAvailable:/ {print $2}' "$MEMINFO" 2>/dev/null)"
swap="$(awk '/^SwapTotal:/ {t=$2} /^SwapFree:/ {f=$2} END {print t-f}' "$MEMINFO" 2>/dev/null)"
avail="${avail:-0}"; swap="${swap:-0}"

agent=0
pid="$(systemctl show -p MainPID --value masjid-agent.service 2>/dev/null || true)"
if [ -n "$pid" ] && [ "$pid" != 0 ]; then
  agent="$(ps -o rss= -p "$pid" 2>/dev/null | tr -d ' ')"
  agent="${agent:-0}"
fi

# comm is cut at 15 characters (WPENetworkProces), hence the prefix match.
renderer="$(ps -eo rss=,comm= 2>/dev/null | awk '$2 ~ /^(cog|WPE|chromium|chrome)/ {s+=$1} END {print s+0}')"

temp=0
if [ -r "$THERMAL" ]; then
  raw="$(cat "$THERMAL" 2>/dev/null)"
  temp="$(awk -v t="${raw:-0}" 'BEGIN {printf "%.1f", t/1000}')"
fi

# OOM lines since boot, minus what the previous sample already reported (state: "<boot_id> <count>").
klog="$( { journalctl -k -b --no-pager -q 2>/dev/null || dmesg 2>/dev/null; } | grep -ciE 'out of memory|oom-kill')"
klog="${klog:-0}"
boot="$(cat "$BOOT_ID_FILE" 2>/dev/null || echo unknown)"
prev_boot=""; prev_count=0
if [ -r "$STATE" ]; then read -r prev_boot prev_count < "$STATE" || true; fi
if [ "$prev_boot" = "$boot" ]; then oom=$((klog - ${prev_count:-0})); else oom="$klog"; fi
[ "$oom" -lt 0 ] && oom=0
mkdir -p "$(dirname "$STATE")" 2>/dev/null && echo "$boot $klog" > "$STATE"

mkdir -p "$(dirname "$OUT")"
[ -s "$OUT" ] || echo "$HEADER" >> "$OUT"
echo "$ts,$avail,$agent,$renderer,$swap,$temp,$oom" >> "$OUT"
