#!/usr/bin/env bash
set -euo pipefail
# Official Google archive, anchored to the checksum in Google's repository XML.
sdk="$RUNNER_TEMP/together-android-sdk"
archive="$RUNNER_TEMP/together-android-commandline.zip"
mkdir -p "$sdk/cmdline-tools/latest"
curl --fail --location --retry 3 'https://dl.google.com/android/repository/commandlinetools-linux-15859902_latest.zip' --output "$archive"
printf '4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583  %s\n' "$archive" | sha256sum --check
unzip -q "$archive" -d "$sdk/unpack"
mv "$sdk/unpack/cmdline-tools/"* "$sdk/cmdline-tools/latest/"
echo "ANDROID_HOME=$sdk" >> "$GITHUB_ENV"
echo "ANDROID_SDK_ROOT=$sdk" >> "$GITHUB_ENV"
echo "$sdk/cmdline-tools/latest/bin" >> "$GITHUB_PATH"
echo "$sdk/platform-tools" >> "$GITHUB_PATH"
# sdkmanager exits once it has read its answers; yes then receives SIGPIPE.
set +o pipefail
yes | "$sdk/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$sdk" --licenses >/dev/null
result=${PIPESTATUS[1]}
set -o pipefail
exit "$result"
