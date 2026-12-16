#!/usr/bin/env bash
# Runs the timing measurements for one build of the offline app on the
# emulator the workflow started (.github/workflows/android.yml):
#
#   scripts/ci-measure.sh LABEL HEAD APK_DIR
#
# Installs APK_DIR/*-offline-debuggable.apk, runs scripts/lag-bench.mjs (history
# steps, frames) and scripts/bot-timing.mjs (bot replies), writes
# e2e-out/lag/LABEL.json and e2e-out/timing/LABEL.json (with their logs next to
# them), and uninstalls the app. Fails when a measurement fails or the
# emulator is gone, so the workflow can run it again on a fresh emulator.

set -u
label=$1
head=$2
apk_dir=$3
pkg=io.github.ruskicoder.chss
mkdir -p e2e-out/lag e2e-out/timing

diagnose() {
  echo "== emulator state: $(timeout 10 adb get-state 2>&1)"
  echo "== host memory"; free -m
  echo "== host kernel log (out of memory, killed processes)"
  sudo dmesg 2>/dev/null | grep -iE 'out of memory|oom|killed process|qemu' | tail -20 || true
}

apk=$(ls "$apk_dir"/*-offline-debuggable.apk 2>/dev/null | head -1)
if [ -z "$apk" ]; then
  echo "no offline APK in $apk_dir"
  exit 1
fi
timeout 120 adb uninstall "$pkg" > /dev/null 2>&1 || true
if ! timeout 300 adb install -r "$apk"; then
  diagnose
  exit 1
fi

status=0
CHSS_HEAD=$head timeout 900 node scripts/lag-bench.mjs --android "$pkg" --label "$label" --out "e2e-out/lag/$label.json" 2>&1 | tee "e2e-out/lag/$label.txt"
[ "${PIPESTATUS[0]}" -eq 0 ] || status=1
if timeout 10 adb get-state > /dev/null 2>&1; then
  CHSS_HEAD=$head timeout 1200 node scripts/bot-timing.mjs --android "$pkg" --label "$label" --out "e2e-out/timing/$label.json" 2>&1 | tee "e2e-out/timing/$label.txt"
  [ "${PIPESTATUS[0]}" -eq 0 ] || status=1
else
  status=1
fi
timeout 30 adb logcat -d -v time -b main,system,crash > "e2e-out/lag/$label-logcat.txt" 2>&1 || true
timeout 120 adb uninstall "$pkg" > /dev/null 2>&1 || true
if [ "$status" -ne 0 ]; then
  diagnose
fi
exit "$status"
