#!/usr/bin/env bash
set -euo pipefail
sdk="${ANDROID_HOME:?Android SDK is required}"
export PATH="$sdk/platform-tools:$sdk/emulator:$PATH"
mkdir -p release-out/android
if [ "$TOGETHER_QA" = 1 ]; then
  apk=android/app/build/outputs/apk/debug/app-debug.apk
  package=app.together.mobile.qa
  node scripts/android-fixture.mjs > /tmp/together-android-fixture.log 2>&1 &
  fixture_pid=$!
else
  apk=android/app/build/outputs/apk/release/app-release.apk
  package=app.together.mobile
fi
"$sdk/build-tools/35.0.0/apksigner" verify --verbose "$apk"
export ANDROID_AVD_HOME="$RUNNER_TEMP/together-android-avd"
mkdir -p "$ANDROID_AVD_HOME"
echo 'no' | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd --name together-smoke --package 'system-images;android-35;default;x86_64' --force
# Standard hosted Ubuntu runners provide /dev/kvm; no paid or self-hosted runner.
sudo chmod a+rw /dev/kvm
emulator -avd together-smoke -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader -accel on -memory 1536 -cores 2 > /tmp/together-emulator.log 2>&1 &
emulator_pid=$!
cleanup() {
  result=$?
  if [ "$result" != 0 ]; then
    echo 'Android emulator diagnostic output:'
    tail -n 70 /tmp/together-emulator.log || true
    adb logcat -d -b crash 2>/dev/null | tail -n 40 || true
    adb exec-out screencap -p > release-out/android/startup.png 2>/dev/null || true
    cat release-out/android/startup.xml 2>/dev/null || true
    cat /tmp/together-android-fixture.log 2>/dev/null || true
  fi
  adb emu kill >/dev/null 2>&1 || true
  if [ -n "${fixture_pid:-}" ]; then kill "$fixture_pid" 2>/dev/null || true; fi
  if [ -n "${emulator_pid:-}" ]; then kill "$emulator_pid" 2>/dev/null || true; fi
}
trap cleanup EXIT
sleep 5
if ! kill -0 "$emulator_pid" 2>/dev/null; then echo 'Emulator exited before connecting'; exit 1; fi
timeout 180 adb wait-for-device
timeout 180 bash -c 'until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 2; done'
adb shell input keyevent 82
adb reverse tcp:3198 tcp:3198
adb install "$apk"
adb logcat -c
adb shell am start -W -n "$package/app.together.mobile.MainActivity"
sleep 10
adb shell pidof "$package"
if adb logcat -d -b crash | grep -q "Process: $package"; then echo 'Android client crashed'; exit 1; fi
# The first accessibility dump enables WebView accessibility. Wait for its
# asynchronous content tree, then require the actual backend text in QA.
for attempt in $(seq 1 15); do
  adb shell uiautomator dump /sdcard/together-ui.xml
  adb pull /sdcard/together-ui.xml release-out/android/startup.xml
  if [ "$TOGETHER_QA" != 1 ] || grep -q 'TOGETHER QA backend reached' release-out/android/startup.xml; then break; fi
  sleep 2
done
if [ "$TOGETHER_QA" = 1 ]; then grep -q 'TOGETHER QA backend reached' release-out/android/startup.xml; fi
adb exec-out screencap -p > release-out/android/startup.png
adb shell am force-stop "$package"
adb uninstall "$package"
cp "$apk" release-out/android/TOGETHER-Android.apk
node --input-type=module -e '
import fs from "node:fs"; import crypto from "node:crypto";
const data=fs.readFileSync("release-out/android/TOGETHER-Android.apk");
fs.writeFileSync("release-out/android/build-info.json", JSON.stringify({
  version: JSON.parse(fs.readFileSync("package.json")).version, platform:"android", appUrl:new URL(process.env.TOGETHER_APP_URL).origin,
  qa:process.env.TOGETHER_QA==="1", startupTested:true, packageInspected:true, signatureVerified:true,
  emulatorApi:35, assets:[{file:"TOGETHER-Android.apk",size:data.length,sha256:crypto.createHash("sha256").update(data).digest("hex")}]
},null,2));'
