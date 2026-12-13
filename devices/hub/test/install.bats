#!/usr/bin/env bats
# Run: npx --yes bats@1.11.0 devices/hub/test
# install.sh is exercised only against a throwaway MASJID_ROOT; nothing here touches the real system.

setup() {
  HUB="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
  T="$BATS_TEST_TMPDIR"
  export MASJID_ROOT="$T/root"
  mkdir -p "$MASJID_ROOT/boot/firmware" "$T/agent" "$T/screen" "$T/phone/assets" "$T/stubs"
  printf '# fake pi config\ndtparam=audio=on\n' > "$MASJID_ROOT/boot/firmware/config.txt"
  echo 'console.log(1)' > "$T/agent/main.js"
  echo '<html></html>' > "$T/screen/index.html"
  echo '<html></html>' > "$T/phone/index.html"
  echo 'body{}' > "$T/phone/assets/app.abc.css"
  export MASJID_AGENT_SRC="$T/agent" MASJID_SCREEN_SRC="$T/screen" MASJID_PHONE_SRC="$T/phone"
}

snapshot() { (cd "$MASJID_ROOT" && find . | LC_ALL=C sort); }

@test "adds ds3231 overlay once" {
  # dry-run reports the change and writes nothing
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"append dtoverlay=i2c-rtc,ds3231"* ]] || false
  ! grep -q ds3231 "$MASJID_ROOT/boot/firmware/config.txt" || false

  # first real (staged) run adds it, second does not mention or repeat it
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"append dtoverlay=i2c-rtc,ds3231"* ]] || false
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [[ "$output" != *"append dtoverlay=i2c-rtc,ds3231"* ]] || false
  [ "$(grep -c '^dtoverlay=i2c-rtc,ds3231$' "$MASJID_ROOT/boot/firmware/config.txt")" -eq 1 ]
}

@test "overlay already present is left alone, even without trailing newline" {
  printf 'dtparam=audio=on\ndtoverlay=i2c-rtc,ds3231' > "$MASJID_ROOT/boot/firmware/config.txt"
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" != *"append dtoverlay"* ]] || false
  printf 'dtparam=audio=on' > "$MASJID_ROOT/boot/firmware/config.txt"
  "$HUB/install.sh" >/dev/null
  [ "$(cat "$MASJID_ROOT/boot/firmware/config.txt")" = "$(printf 'dtparam=audio=on\ndtoverlay=i2c-rtc,ds3231')" ]
}

@test "dry-run changes nothing and prints the plan" {
  before="$(snapshot)"
  cfg_before="$(cat "$MASJID_ROOT/boot/firmware/config.txt")"
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ]
  [ "$(cat "$MASJID_ROOT/boot/firmware/config.txt")" = "$cfg_before" ]
  [[ "$output" == *"apt-get install"* ]] || false
  [[ "$output" == *"cage"* && "$output" == *"cog"* && "$output" == *"zram-tools"* && "$output" == *"i2c-tools"* ]] || false
  [[ "$output" == *"fake-hwclock"* ]] || false
  [[ "$output" == *"masjid-agent.service"* && "$output" == *"masjid-kiosk.service"* && "$output" == *"masjid-renderer-restart.timer"* ]] || false
}

@test "staged install lays out files and is idempotent" {
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  R="$MASJID_ROOT"
  [ -f "$R/opt/masjid/agent/main.js" ]
  [ -f "$R/opt/masjid/screen/index.html" ]
  [ -x "$R/opt/masjid/bin/masjid-renderer-restart" ]
  for u in masjid-agent.service masjid-kiosk.service masjid-renderer-restart.service masjid-renderer-restart.timer; do
    cmp "$HUB/systemd/$u" "$R/etc/systemd/system/$u"
  done
  grep -qx 'ALGO=zstd' "$R/etc/default/zramswap"
  grep -qx 'PERCENT=50' "$R/etc/default/zramswap"
  grep -qx 'RuntimeWatchdogSec=15' "$R/etc/systemd/system.conf.d/10-masjid-watchdog.conf"
  [ -d "$R/var/lib/masjid" ] && [ -d "$R/var/log/masjid" ]
  [ ! -e "$R/etc/systemd/system/masjid-kiosk.service.d/renderer.conf" ]
  before="$(snapshot)"
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ]
}

@test "installs masjid-quran-audio" {
  echo 'console.log(1)' > "$T/agent/quran-audio.js"
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"/usr/local/bin/masjid-quran-audio"* ]] || false
  [ ! -e "$MASJID_ROOT/usr/local/bin/masjid-quran-audio" ]
  "$HUB/install.sh" >/dev/null
  R="$MASJID_ROOT"
  [ -x "$R/usr/local/bin/masjid-quran-audio" ]
  cmp "$HUB/bin/masjid-quran-audio" "$R/usr/local/bin/masjid-quran-audio"
  grep -q 'node "\$JS"' "$R/usr/local/bin/masjid-quran-audio"
  # the tool it runs comes with the agent, and the recitation directory exists for it
  [ -f "$R/opt/masjid/agent/quran-audio.js" ]
  [ -d "$R/var/lib/masjid/quran-audio" ]
  # re-running changes nothing
  before="$(snapshot)"
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ]
}

@test "installs the phone page where the agent looks for it" {
  grep -qx 'Environment=MASJID_PHONE_DIR=/opt/masjid/phone' "$HUB/systemd/masjid-agent.service"
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"/opt/masjid/phone"* ]] || false
  [ ! -e "$MASJID_ROOT/opt/masjid/phone" ]
  "$HUB/install.sh" >/dev/null
  R="$MASJID_ROOT"
  [ -f "$R/opt/masjid/phone/index.html" ]
  cmp "$T/phone/assets/app.abc.css" "$R/opt/masjid/phone/assets/app.abc.css"
  # a rebuilt phone page is copied again; an unchanged one is left alone
  echo 'body{color:red}' > "$T/phone/assets/app.def.css"
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [ -f "$R/opt/masjid/phone/assets/app.def.css" ]
  before="$(snapshot)"
  run "$HUB/install.sh"
  [[ "$output" == *"unchanged: /opt/masjid/phone"* ]] || false
  [ "$(snapshot)" = "$before" ]
  # a missing build is refused with the build command
  rm "$T/phone/index.html"
  run "$HUB/install.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"$T/phone/index.html not found"* ]] || false
}

@test "agent changes are re-copied on re-run" {
  "$HUB/install.sh" >/dev/null
  echo 'console.log(2)' > "$T/agent/main.js"
  "$HUB/install.sh" >/dev/null
  grep -q 'log(2)' "$MASJID_ROOT/opt/masjid/agent/main.js"
}

@test "chromium fallback installs a kiosk drop-in; switching back removes it" {
  mkdir -p "$MASJID_ROOT/etc/masjid"
  echo chromium > "$MASJID_ROOT/etc/masjid/renderer"
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"chromium"* ]] || false
  "$HUB/install.sh" >/dev/null
  d="$MASJID_ROOT/etc/systemd/system/masjid-kiosk.service.d/renderer.conf"
  grep -q '^ExecStart=$' "$d"
  grep -Eq '^ExecStart=/usr/bin/cage -- /usr/bin/chromium --kiosk --noerrdialogs --disable-features=Translate --js-flags=--max-old-space-size=192 http://localhost/tv$' "$d"
  echo cog > "$MASJID_ROOT/etc/masjid/renderer"
  "$HUB/install.sh" >/dev/null
  [ ! -e "$d" ]
}

@test "kiosk unit restarts always" {
  u="$HUB/systemd/masjid-kiosk.service"
  grep -qx 'Restart=always' "$u"
  grep -Eq '^ExecStart=/usr/bin/cage -- /usr/bin/cog http://localhost/tv$' "$u"
  grep -qx 'User=kiosk' "$u"
  grep -qx 'TimeoutStartSec=infinity' "$u"
  grep -Eq '^ExecStartPre=/bin/sh -c .until curl -fsS .*http://localhost/api/version; do sleep 2; done.$' "$u"
}

@test "nightly timer at 01:00" {
  grep -qx 'OnCalendar=\*-\*-\* 01:00:00' "$HUB/systemd/masjid-renderer-restart.timer"
  grep -qx 'WantedBy=timers.target' "$HUB/systemd/masjid-renderer-restart.timer"
  grep -qx 'ExecStart=/opt/masjid/bin/masjid-renderer-restart' "$HUB/systemd/masjid-renderer-restart.service"
}

stub_tools() {
  # $1 = curl behaviour: quiet | notquiet | fail
  cat > "$T/stubs/curl" <<EOF
#!/bin/sh
case "$1" in
  quiet) echo '{"quiet":true}' ;;
  notquiet) echo '{"quiet":false}' ;;
  fail) exit 7 ;;
esac
EOF
  cat > "$T/stubs/systemctl" <<EOF
#!/bin/sh
echo "\$@" >> "$T/systemctl.log"
EOF
  chmod +x "$T/stubs/curl" "$T/stubs/systemctl"
  : > "$T/systemctl.log"
}

@test "restart skips quiet" {
  stub_tools quiet
  PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-renderer-restart"
  [ "$status" -eq 0 ]
  [ ! -s "$T/systemctl.log" ]
}

@test "restart happens when not quiet" {
  stub_tools notquiet
  PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-renderer-restart"
  [ "$status" -eq 0 ]
  [ "$(cat "$T/systemctl.log")" = "restart masjid-kiosk.service" ]
}

@test "restart happens when the agent does not answer" {
  stub_tools fail
  PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-renderer-restart"
  [ "$status" -eq 0 ]
  [ "$(cat "$T/systemctl.log")" = "restart masjid-kiosk.service" ]
}

@test "agent memory capped" {
  u="$HUB/systemd/masjid-agent.service"
  grep -qx 'MemoryMax=200M' "$u"
  grep -qx 'Restart=always' "$u"
  grep -qx 'User=masjid' "$u"
  grep -qx 'ExecStart=/usr/bin/node /opt/masjid/agent/main.js' "$u"
  grep -qx 'AmbientCapabilities=CAP_NET_BIND_SERVICE' "$u"
  grep -qx 'CapabilityBoundingSet=CAP_NET_BIND_SERVICE' "$u"
  grep -qx 'NoNewPrivileges=true' "$u"
  grep -qx 'ProtectSystem=strict' "$u"
  grep -qx 'ReadWritePaths=/var/lib/masjid /var/log/masjid' "$u"
  grep -qx 'PrivateTmp=true' "$u"
  grep -qx 'Environment=MASJID_DATA_DIR=/var/lib/masjid' "$u"
  grep -qx 'Environment=MASJID_SCREEN_DIR=/opt/masjid/screen' "$u"
  grep -qx 'Environment=MASJID_STATE_FILE=/var/lib/masjid/clock.json' "$u"
  grep -qx 'Environment=NODE_ENV=production' "$u"
  ! grep -q MASJID_DEV_CLOCK "$u" || false
}

@test "scripts are syntactically valid (and shellcheck-clean when available)" {
  bash -n "$HUB/install.sh"
  sh -n "$HUB/bin/masjid-renderer-restart"
  if command -v shellcheck >/dev/null; then
    shellcheck "$HUB/install.sh" "$HUB/bin/masjid-renderer-restart"
  fi
}

@test "overlay with extra params is not duplicated" {
  printf 'dtoverlay=i2c-rtc,ds3231,addr=0x68\n' > "$MASJID_ROOT/boot/firmware/config.txt"
  run "$HUB/install.sh" --dry-run
  [[ "$output" != *"append dtoverlay"* ]] || false
  "$HUB/install.sh" >/dev/null
  [ "$(grep -c 'ds3231' "$MASJID_ROOT/boot/firmware/config.txt")" -eq 1 ]
}

@test "overlay appended under [all] when last section is model-specific" {
  printf '[all]\ndtparam=audio=on\n[pi5]\ndtparam=pciex1\n' > "$MASJID_ROOT/boot/firmware/config.txt"
  "$HUB/install.sh" >/dev/null
  [ "$(tail -n2 "$MASJID_ROOT/boot/firmware/config.txt")" = "$(printf '[all]\ndtoverlay=i2c-rtc,ds3231')" ]
  # already under [all]: no second header
  printf '[pi5]\nx=1\n[all]\ny=2\n' > "$MASJID_ROOT/boot/firmware/config.txt"
  "$HUB/install.sh" >/dev/null
  [ "$(grep -c '^\[all\]' "$MASJID_ROOT/boot/firmware/config.txt")" -eq 1 ]
}

@test "install fails clearly when Node is older than 22" {
  printf '#!/bin/sh\necho v18.19.0\n' > "$T/stubs/node"
  chmod +x "$T/stubs/node"
  MASJID_CHECK_NODE=1 PATH="$T/stubs:$PATH" run "$HUB/install.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"Node.js >= 22 is required"* ]] || false
  [[ "$output" == *"v18.19.0"* ]] || false
}

@test "install.sh sets noninteractive apt and a pipefail NodeSource pipe" {
  grep -q 'export DEBIAN_FRONTEND=noninteractive' "$HUB/install.sh"
  grep -q "set -o pipefail; curl -fsSL https://deb.nodesource.com/setup_22.x" "$HUB/install.sh"
}

# --- RTC load at boot and hourly save (C2 / R23) -----------------------------------------------

stub_clock_tools() {
  # $1 = what timedatectl reports for NTPSynchronized: yes | no | fail
  cat > "$T/stubs/timedatectl" <<EOF2
#!/bin/sh
case "$1" in
  yes) echo yes ;;
  no) echo no ;;
  fail) exit 1 ;;
esac
EOF2
  cat > "$T/stubs/hwclock" <<EOF2
#!/bin/sh
echo "\$@" >> "$T/hwclock.log"
EOF2
  chmod +x "$T/stubs/timedatectl" "$T/stubs/hwclock"
  : > "$T/hwclock.log"
}

@test "rtc save writes the RTC from the system clock only when NTP is synced" {
  stub_clock_tools yes
  touch "$T/rtc0"
  MASJID_RTC_DEV="$T/rtc0" PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-rtc-save"
  [ "$status" -eq 0 ]
  [ "$(cat "$T/hwclock.log")" = "--systohc --rtc=$T/rtc0 --utc" ]
}

@test "rtc save never writes the RTC when NTP is not synced (reloads the system clock from it instead)" {
  for mode in no fail; do
    stub_clock_tools "$mode"
    touch "$T/rtc0"
    MASJID_RTC_DEV="$T/rtc0" PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-rtc-save"
    [ "$status" -eq 0 ]
    ! grep -q -- '--systohc' "$T/hwclock.log" || false
    [ "$(cat "$T/hwclock.log")" = "--hctosys --rtc=$T/rtc0 --utc" ]
  done
}

@test "rtc save does nothing, successfully, when there is no RTC" {
  for mode in yes no; do
    stub_clock_tools "$mode"
    MASJID_RTC_DEV="$T/absent" PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-rtc-save"
    [ "$status" -eq 0 ]
    [[ "$output" == *"no RTC"* ]] || false
    [ ! -s "$T/hwclock.log" ]
  done
}

@test "rtc load sets the system clock from the RTC at boot" {
  stub_clock_tools no
  touch "$T/rtc0"
  MASJID_RTC_DEV="$T/rtc0" PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-rtc-load"
  [ "$status" -eq 0 ]
  [ "$(cat "$T/hwclock.log")" = "--hctosys --rtc=$T/rtc0 --utc" ]
}

@test "rtc load gives up cleanly when there is no RTC" {
  stub_clock_tools no
  MASJID_RTC_DEV="$T/absent" MASJID_RTC_WAIT=0 PATH="$T/stubs:$PATH" run "$HUB/bin/masjid-rtc-load"
  [ "$status" -eq 0 ]
  [[ "$output" == *"no RTC"* ]] || false
  [ ! -s "$T/hwclock.log" ]
}

@test "rtc units: load before the agent and time-sync, save hourly" {
  l="$HUB/systemd/masjid-rtc-load.service"
  grep -qx 'Type=oneshot' "$l"
  grep -qx 'ExecStart=/opt/masjid/bin/masjid-rtc-load' "$l"
  grep -Eq '^Before=.*masjid-agent\.service' "$l"
  grep -Eq '^Before=.*time-sync\.target' "$l"
  grep -qx 'WantedBy=sysinit.target' "$l"
  grep -qx 'OnCalendar=hourly' "$HUB/systemd/masjid-rtc-save.timer"
  grep -qx 'WantedBy=timers.target' "$HUB/systemd/masjid-rtc-save.timer"
  grep -qx 'ExecStart=/opt/masjid/bin/masjid-rtc-save' "$HUB/systemd/masjid-rtc-save.service"
  grep -qx 'Type=oneshot' "$HUB/systemd/masjid-rtc-save.service"
  sh -n "$HUB/bin/masjid-rtc-load"
  sh -n "$HUB/bin/masjid-rtc-save"
  if command -v shellcheck >/dev/null; then shellcheck "$HUB/bin/masjid-rtc-load" "$HUB/bin/masjid-rtc-save"; fi
}

@test "install lays out and enables the rtc units, and installs hwclock" {
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"util-linux-extra"* ]] || false
  [[ "$output" == *"enable"*"masjid-rtc-load.service"* ]] || false
  [[ "$output" == *"enable"*"masjid-rtc-save.timer"* ]] || false
  "$HUB/install.sh" >/dev/null
  R="$MASJID_ROOT"
  for u in masjid-rtc-load.service masjid-rtc-save.service masjid-rtc-save.timer; do
    cmp "$HUB/systemd/$u" "$R/etc/systemd/system/$u"
  done
  [ -x "$R/opt/masjid/bin/masjid-rtc-load" ] && [ -x "$R/opt/masjid/bin/masjid-rtc-save" ]
}

# --- timezone (M1) -----------------------------------------------------------------------------

@test "timezone defaults to Asia/Jakarta" {
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"timedatectl set-timezone Asia/Jakarta"* ]] || false
}

@test "timezone can be chosen and is validated" {
  run "$HUB/install.sh" --dry-run --timezone Asia/Makassar
  [ "$status" -eq 0 ]
  [[ "$output" == *"timedatectl set-timezone Asia/Makassar"* ]] || false
  run "$HUB/install.sh" --dry-run --timezone=Asia/Jayapura
  [ "$status" -eq 0 ]
  [[ "$output" == *"timedatectl set-timezone Asia/Jayapura"* ]] || false
  run "$HUB/install.sh" --dry-run --timezone Mars/Olympus_Mons
  [ "$status" -ne 0 ]
  [[ "$output" == *"unknown timezone"* ]] || false
  run "$HUB/install.sh" --dry-run --timezone ../../etc/passwd
  [ "$status" -ne 0 ]
  run "$HUB/install.sh" --dry-run --timezone
  [ "$status" -ne 0 ]
  # staged runs skip the system call
  run "$HUB/install.sh" --timezone Asia/Makassar
  [ "$status" -eq 0 ]
  [[ "$output" == *"[staging] skipped: timedatectl set-timezone Asia/Makassar"* ]] || false
}

# --- hotspot (Task 9): installed, not enabled -------------------------------------------------

@test "install lays out masjid-net and its units but does not enable the hotspot" {
  run "$HUB/install.sh" --dry-run
  [ "$status" -eq 0 ]
  [[ "$output" == *"hostapd"* && "$output" == *"dnsmasq"* && "$output" == *"nftables"* && "$output" == *"avahi-daemon"* ]] || false
  # one call per unit (a masked hostapd must not hide a failure to stop dnsmasq); avahi is left alone
  [[ "$output" == *"run: systemctl disable --now dnsmasq.service"* ]] || false
  [[ "$output" == *"run: systemctl disable --now hostapd.service"* ]] || false
  ! printf '%s\n' "$output" | grep -E 'systemctl (disable|stop|mask)' | grep -q avahi || false
  ! printf '%s\n' "$output" | grep -E 'systemctl (enable|start)' | grep -q 'masjid-net' || false
  [[ "$output" == *"masjid-net setup"* ]] || false
  [ ! -e "$MASJID_ROOT/usr/local/bin/masjid-net" ]
  "$HUB/install.sh" >/dev/null
  R="$MASJID_ROOT"
  [ -x "$R/usr/local/bin/masjid-net" ]
  cmp "$HUB/net/masjid-net" "$R/usr/local/bin/masjid-net"
  for f in hostapd.conf.in dnsmasq.conf.in nftables.conf.in avahi-daemon.conf.in sysctl.conf.in nm-unmanaged.conf.in masjid-net-ap.service.in ap-dropin.conf; do
    cmp "$HUB/net/$f" "$R/opt/masjid/net/$f"
  done
  for u in masjid-net.path masjid-net.service; do
    cmp "$HUB/systemd/$u" "$R/etc/systemd/system/$u"
  done
  # nothing rendered or enabled yet
  [ ! -e "$R/etc/masjid/net.conf" ] && [ ! -e "$R/etc/hostapd/hostapd.conf" ] && [ ! -e "$R/etc/nftables.conf" ]
  before="$(snapshot)"
  run "$HUB/install.sh"
  [ "$(snapshot)" = "$before" ]
}

@test "the installed masjid-net finds its templates and sets up from /usr/local/bin" {
  "$HUB/install.sh" >/dev/null
  run "$MASJID_ROOT/usr/local/bin/masjid-net" setup small
  [ "$status" -eq 0 ]
  grep -qx 'ap_isolate=1' "$MASJID_ROOT/etc/hostapd/hostapd.conf"
  # once set up, re-running the installer leaves the hotspot services alone
  run "$HUB/install.sh" --dry-run
  [[ "$output" != *"disable --now dnsmasq.service"* ]] || false
  [[ "$output" != *"disable --now hostapd.service"* ]] || false
}

@test "warns when the phone build has no Quran data, and stays quiet when it has" {
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"quran/index.json is missing"* ]] || false
  [[ "$output" == *"Quran reader will say not installed"* ]] || false
  mkdir -p "$T/phone/quran"; echo '{}' > "$T/phone/quran/index.json"
  run "$HUB/install.sh"
  [ "$status" -eq 0 ]
  [[ "$output" != *"quran/index.json is missing"* ]] || false
}

@test "install.sh pins the C locale and its header names the Quran build steps" {
  grep -qx 'export LC_ALL=C' "$HUB/install.sh"
  grep -q 'run build:data' "$HUB/install.sh"
  run "$HUB/install.sh" --help
  [[ "$output" == *"run build:data"* ]] || false
}
