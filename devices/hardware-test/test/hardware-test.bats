#!/usr/bin/env bats
# Run: npx --yes bats@1.11.0 devices/hardware-test/test
# Everything runs against a throwaway MASJID_ROOT or with stubbed system commands.

setup() {
  HT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
  T="$BATS_TEST_TMPDIR"
  export MASJID_ROOT="$T/root"
  mkdir -p "$MASJID_ROOT" "$T/stubs"
}

snapshot() { (cd "$MASJID_ROOT" && find . | LC_ALL=C sort); }

@test "setup-test-ap dry-run changes nothing and shows hostapd with isolation" {
  run "$HT/ap/setup-test-ap.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"would install /etc/hostapd/hostapd.conf"* ]] || false
  [[ "$output" == *"would run: systemctl restart hostapd.service"* ]] || false
  [ -z "$(snapshot | tail -n +2)" ]
  grep -q '^ap_isolate=1$' "$HT/ap/hostapd.conf"
  grep -q '^country_code=ID$' "$HT/ap/hostapd.conf"
  grep -q '^channel=6$' "$HT/ap/hostapd.conf"
  grep -q '^hw_mode=g$' "$HT/ap/hostapd.conf"
}

@test "setup-test-ap installs once, keeps the generated passphrase, is idempotent" {
  run "$HT/ap/setup-test-ap.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Generated Wi-Fi passphrase"* ]] || false
  pass="$(sed -n 's/^wpa_passphrase=//p' "$MASJID_ROOT/etc/hostapd/hostapd.conf")"
  [ "${#pass}" -eq 12 ]
  ! grep -q '@PASSPHRASE@' "$MASJID_ROOT/etc/hostapd/hostapd.conf" || false
  [ "$(stat -c %a "$MASJID_ROOT/etc/hostapd/hostapd.conf" 2>/dev/null || stat -f %Lp "$MASJID_ROOT/etc/hostapd/hostapd.conf")" = 600 ]
  grep -q 'DAEMON_CONF=' "$MASJID_ROOT/etc/default/hostapd"

  run "$HT/ap/setup-test-ap.sh"
  [ "$status" -eq 0 ]
  [[ "$output" != *"Generated Wi-Fi passphrase"* ]] || false
  [[ "$output" != *"==> install"* ]] || false
  [ "$(sed -n 's/^wpa_passphrase=//p' "$MASJID_ROOT/etc/hostapd/hostapd.conf")" = "$pass" ]
}

@test "setup-test-ap refuses when the SSH session comes in over wlan0, --force overrides" {
  export SSH_CONNECTION="10.0.0.5 50000 192.168.1.77 22" MASJID_WLAN_IPS="192.168.1.77"
  run "$HT/ap/setup-test-ap.sh" --dry-run
  [ "$status" -ne 0 ]
  [[ "$output" == *"connected through wlan0"* ]] || false
  run "$HT/ap/setup-test-ap.sh" --dry-run --force
  [ "$status" -eq 0 ]
  MASJID_WLAN_IPS="192.168.50.9" run "$HT/ap/setup-test-ap.sh" --dry-run
  [ "$status" -eq 0 ]
}

@test "setup-test-ap rejects short passphrase" {
  run "$HT/ap/setup-test-ap.sh" --passphrase abc
  [ "$status" -ne 0 ]
  [[ "$output" == *"8-63"* ]] || false
}

@test "setup-player requires --hub and validates it" {
  run "$HT/player/setup-player.sh" --dry-run
  [ "$status" -ne 0 ]
  [[ "$output" == *"--hub"* ]] || false
  run "$HT/player/setup-player.sh" --hub 'x;rm -rf /' --dry-run
  [ "$status" -ne 0 ]
}

@test "setup-player dry-run changes nothing" {
  run "$HT/player/setup-player.sh" --hub 192.168.50.1 --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"would install /etc/systemd/system/masjid-kiosk.service"* ]] || false
  [[ "$output" == *"would install /opt/masjid/bin/masjid-memlog"* ]] || false
  [ -z "$(snapshot | tail -n +2)" ]
}

@test "setup-player writes the kiosk unit for the hub, with Restart=always, and is idempotent" {
  run "$HT/player/setup-player.sh" --hub 192.168.50.1
  [ "$status" -eq 0 ]
  u="$MASJID_ROOT/etc/systemd/system/masjid-kiosk.service"
  grep -q 'cog http://192.168.50.1/tv?screen=women' "$u"
  grep -q '^Restart=always' "$u"
  ! grep -q '@HUB@' "$u" || false
  grep -q zstd "$MASJID_ROOT/etc/default/zramswap"
  [ -x "$MASJID_ROOT/opt/masjid/bin/masjid-memlog" ]
  before="$(snapshot)"
  run "$HT/player/setup-player.sh" --hub 192.168.50.1
  [ "$status" -eq 0 ]
  [[ "$output" != *"==> install"* ]] || false
  [ "$before" = "$(snapshot)" ]
  # a different hub rewrites the unit
  run "$HT/player/setup-player.sh" --hub 10.0.0.9
  grep -q 'http://10.0.0.9/tv?screen=women' "$u"
}

@test "install-memlog dry-run, then staged install" {
  run "$HT/install-memlog.sh" --dry-run
  [ "$status" -eq 0 ]
  [ -z "$(snapshot | tail -n +2)" ]
  run "$HT/install-memlog.sh"
  [ "$status" -eq 0 ]
  [ -x "$MASJID_ROOT/opt/masjid/bin/masjid-memlog" ]
  grep -q 'OnUnitActiveSec=60s' "$MASJID_ROOT/etc/systemd/system/masjid-memlog.timer"
}

# --- memlog.sh with stubbed ps / systemctl / journalctl ---------------------------------------
memlog_env() {
  export MEMLOG_OUT="$T/mem.csv" MEMLOG_STATE="$T/state" MEMLOG_BOOT_ID="$T/boot_id"
  export MEMLOG_MEMINFO="$T/meminfo" MEMLOG_THERMAL="$T/temp"
  echo boot-A > "$T/boot_id"
  printf 'MemAvailable:  300000 kB\nSwapTotal: 100000 kB\nSwapFree: 90000 kB\n' > "$MEMLOG_MEMINFO"
  echo 54321 > "$MEMLOG_THERMAL"
  cat > "$T/stubs/ps" <<'S'
#!/bin/sh
case "$*" in
  *"-p 4242"*) echo "  88000" ;;
  *) printf '%s\n' "100000 cog" "50000 WPEWebProcess" "20000 WPENetworkProces" "7000 bash" "900 cage" ;;
esac
S
  cat > "$T/stubs/systemctl" <<'S'
#!/bin/sh
echo "${STUB_AGENT_PID:-4242}"
S
  cat > "$T/stubs/journalctl" <<'S'
#!/bin/sh
i=0
while [ "$i" -lt "${STUB_OOM_LINES:-0}" ]; do i=$((i+1)); echo "kernel: Out of memory: Killed process $i"; done
echo "kernel: unrelated line"
S
  chmod +x "$T/stubs/"*
  export PATH="$T/stubs:$PATH"
}

@test "memlog on the hub: sums renderer processes, reads agent pid, header once" {
  memlog_env
  run "$HT/memlog.sh"
  [ "$status" -eq 0 ]
  run "$HT/memlog.sh"
  [ "$(head -n1 "$T/mem.csv")" = "ts,MemAvailable_kB,agent_rss_kB,renderer_rss_kB,swap_used_kB,cpu_temp_c,oom" ]
  [ "$(grep -c '^ts,' "$T/mem.csv")" -eq 1 ]
  line="$(tail -n1 "$T/mem.csv")"
  [[ "$line" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}[+-][0-9]{4},300000,88000,170000,10000,54.3,0$ ]] || false
}

@test "memlog on the player: no agent writes 0" {
  memlog_env
  STUB_AGENT_PID=0 run "$HT/memlog.sh"
  [ "$status" -eq 0 ]
  [[ "$(tail -n1 "$T/mem.csv")" == *",300000,0,170000,10000,"* ]] || false
}

@test "memlog oom column counts new kernel lines since the last sample, resets on a new boot" {
  memlog_env
  STUB_OOM_LINES=0 "$HT/memlog.sh"
  STUB_OOM_LINES=2 "$HT/memlog.sh"
  STUB_OOM_LINES=2 "$HT/memlog.sh"
  STUB_OOM_LINES=3 "$HT/memlog.sh"
  echo boot-B > "$T/boot_id"
  STUB_OOM_LINES=1 "$HT/memlog.sh"
  run awk -F, 'NR>1 {printf "%s ", $7}' "$T/mem.csv"
  [ "$output" = "0 2 0 1 1 " ]
}

@test "analyse.mjs CLI reads a CSV, prints failures and exits non-zero on failure" {
  node -e 'import("'"$HT"'/test/make-log.mjs").then(m => { const f = require("fs"); f.writeFileSync(process.argv[1], m.makeLog()); f.writeFileSync(process.argv[2], m.makeLog({days: 2})); })' "$T/ok.csv" "$T/short.csv"
  run node "$HT/analyse.mjs" "$T/ok.csv"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"pass": true'* ]] || false
  run node "$HT/analyse.mjs" "$T/short.csv"
  [ "$status" -eq 1 ]
  [[ "$output" == *"log covers"* ]] || false
}

@test "loadtest --dry-run prints the plan without network" {
  run node "$HT/loadtest.mjs" --dry-run --phones 10 --audio 3 --minutes 0.5
  [ "$status" -eq 0 ]
  [[ "$output" == *'"chunkBytes": 8000'* ]] || false
  [[ "$output" == *'"connections": 10'* ]] || false
  run node "$HT/loadtest.mjs" --dry-run
  [[ "$output" == *'"connections": 100'* ]] || false
  [[ "$output" == *'"clients": 30'* ]] || false
  run node "$HT/loadtest.mjs"
  [ "$status" -eq 2 ]
}

@test "loadtest --profile phone --dry-run prints the plan" {
  run node "$HT/loadtest.mjs" --profile phone --dry-run --phones 40 --audio 12 --minutes 0.5
  [ "$status" -eq 0 ]
  [[ "$output" == *'"profile": "phone"'* ]] || false
  [[ "$output" == *'"connections": 40'* ]] || false
  [[ "$output" == *'"/m/"'* ]] || false
  [[ "$output" == *'"/api/snapshot"'* ]] || false
  [[ "$output" == *'"revalidateEveryS": 300'* ]] || false
  [[ "$output" == *'"streamingShare": 0.3'* ]] || false
  [[ "$output" == *'"clients": 12'* ]] || false
  # the default profile is the TV one
  run node "$HT/loadtest.mjs" --dry-run
  [[ "$output" == *'"/tv"'* ]] || false
  run node "$HT/loadtest.mjs" --profile nope --dry-run
  [ "$status" -eq 2 ]
}
