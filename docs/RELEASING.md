# Build and release TOGETHER

Repository: https://github.com/ffbfhf229-collab/TOGETHER
Version: 1.0.0. Repository root is the original 04_APP directory.

## Zero-cost policy

Keep this repository PUBLIC. Workflows fail closed on private repositories and
use only standard windows-2022, macos-26-intel, macos-26, ubuntu-22.04 and ubuntu-24.04 runners.
No paid features, domains, hosted services, certificates or memberships are
activated. Artifact retention is one day; no build caches are uploaded. Free
client distribution does not provide free production backend infrastructure.

## Local QA

Install Node 24, JDK 17 and Android SDK 36/build-tools 35.0.0 for Android. Gradle
8.13 is pinned with its distribution SHA-256. Install dependencies with `npm ci`
and `npm ci --prefix desktop`. Then run
`node desktop/node_modules/electron/install.js` to install the test runtime. Use the platform's own OS to package Electron.

```powershell
$env:TOGETHER_APP_URL='http://127.0.0.1:3198'
npm --prefix desktop run build:win -- --qa
node scripts/desktop-smoke.mjs
$env:TOGETHER_QA='1'
.\android\gradlew.bat -p android assembleDebug lintDebug
```

On macOS/Linux, export the variables and use build:mac/build:linux. Set
TOGETHER_ARCH=x64 or arm64 on the matching macOS runner. Linux needs its normal
Electron system libraries and Xvfb for headless tests. Every QA package remains
local or in short-lived Actions artifacts; it is not a public release.

On this Windows Codex environment Java NIO's Unix sockets failed. A process-local
`JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:/together-no-unix-sockets-does-not-exist`
made Java use its TCP fallback. Do not create that nonexistent directory. This is
a build-environment workaround, not a required application setting.

## GitHub setup

Actions → Build multiplatform clients → Run workflow → mode qa builds all native
targets with local fixture startup checks. Artifacts require GitHub sign-in and
are intentionally not end-user downloads.

Before a release, set repository variable TOGETHER_APP_URL to the actual healthy
HTTPS origin. The build probes /api/health and /api/manifest, and refuses
localhost, credentials and placeholder addresses. Configure production database,
media, e-mail, legal information and the launch checks separately.

For Android release signing, create and back up a persistent keystore with alias
`together`. Store its base64 bytes in the ANDROID_KEYSTORE_BASE64 Actions secret
and its password in ANDROID_KEYSTORE_PASSWORD. Never commit either. Keep a safe
backup; losing the key prevents updates to already installed APKs. No Google Play
account is required merely to create a self-signed APK; regional installation and
verification requirements still apply.

## Version and draft

Keep package.json, desktop/package.json and Android versionName in sync. Increase
Android versionCode for subsequent Android releases. Commit reviewed source, then
tag v1.0.0 and push that tag. The tag must match the package versions.

The workflow runs source checks, builds and tests all platforms, checks APK
signatures and package hashes, and assembles six native packages plus checksums.
All clients must point to the same origin. Failed, missing or QA packages prevent
draft creation. The workflow never publishes a draft automatically.

Review actual startup screenshots, installation results, sign-in/sign-up and the
production feature paths on the target devices. Check the known launch issues in
TOGETHER_PRODUCTION_LAUNCH_REPORT.md. A desktop startup fixture is not a substitute
for real backend/device acceptance. Publish only after these checks pass. Use
GitHub Releases → the verified draft → Publish release, or GitHub CLI after the
same review. No unfinished release should be published merely to produce a URL.

## Downloads in the website

After a verified release exists, configure DESKTOP_WINDOWS_URL,
DESKTOP_MAC_ARM64_URL and DESKTOP_MAC_X64_URL to its actual HTTPS assets. The
current download page supports those desktop links and the browser/PWA routes.
Linux/Android remain available directly from GitHub Releases. Local QA packages
are no longer copied into public/downloads automatically. A file-based website
manifest additionally requires release.appUrl and release.verified=true; old
localhost manifests are hidden.

## Tests and secrets

Install the WebKit test browser once with `npx playwright install webkit`.
WebKit tests emulate an iPhone viewport; physical Safari Home Screen installation
still requires device acceptance.

npm run release:check creates a fresh isolated database and fresh test secrets.
It checks types, lint, release URL guards, storage, API flows, desktop/mobile/WebKit
browser journeys and a web production build. It never uses production members.
Screenshots can be regenerated with node scripts/capture-release-screenshots.mjs;
they show only an isolated demo account.

The original local master history remains available locally. Public main retains
its three commit trees/messages/dates, replacing private author addresses with
the owner's GitHub noreply identity. Only main is uploaded; never push the old
master branch or local backup bundle to the public remote.

The source checks run as the unprivileged Ubuntu runner user. PostgreSQL correctly
refuses the elevated administrator token used by GitHub Windows runners; desktop
Windows installation checks still run on Windows. Android SDK command-line tools
are downloaded from Google with a pinned checksum instead of relying on runner
image preinstallation.
