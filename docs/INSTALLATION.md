# Install TOGETHER

Status: no production release is published yet. Never treat a QA installer as a
working public service. The release page will contain only verified packages.

## Verify your download

Download the intended package and `SHA256SUMS.txt` from the same public release.
On Windows run `Get-FileHash .\TOGETHER-Windows-x64.exe -Algorithm SHA256`.
On macOS run `shasum -a 256 TOGETHER-macOS-arm64.dmg`; on Linux run
`sha256sum -c SHA256SUMS.txt --ignore-missing`. Compare the entire checksum.
Checksums detect file changes; they do not replace publisher identity verification.

## Windows 10 and Windows 11

Use the x64 EXE on an x64 system. It installs per user, creates Start-menu and
desktop shortcuts, and preserves local sessions on uninstall. Close the client
before uninstalling through Settings → Apps. No administrator access is normally
needed. No purchased Authenticode certificate is configured, so Windows may show
an unknown-publisher warning. Download only from the verified repository.

## macOS

Electron 45 requires macOS 13 Ventura or newer. Choose arm64 for Apple Silicon
and x64 for Intel. Open the DMG and drag TOGETHER to Applications; eject the image.
Remove the application from Applications to uninstall. No Developer ID membership
or Apple notarization has been purchased. Gatekeeper can block an unsigned or
unnotarized app. Do not disable system security globally. Use the HTTPS PWA when
the operating system does not allow the downloaded client.

## Linux

Targets are x64 on distributions still supported by Chromium and the distribution
maintainer. AppImage: `chmod +x TOGETHER-Linux.AppImage`, then run it. Some systems
need the distribution's FUSE 2 package. If FUSE is unavailable, the AppImage's
`--appimage-extract` option extracts its payload, whose `AppRun` starts the app.
Keep the Chromium sandbox enabled; do not use `--no-sandbox` as an installation fix.

Debian/Ubuntu: `sudo apt install ./TOGETHER-Linux.deb`; remove using
`sudo apt remove together-desktop`. The package includes launcher/icon metadata.
Distribution dependencies and desktop policies vary; the desktop workflow tests
Ubuntu 22.04. Newer distributions can restrict unprivileged user namespaces and
block the AppImage sandbox. Prefer the installed Debian package on those systems;
do not disable the sandbox or system security globally.

## Android

Android 11+ with an updated Android System WebView. Download the signed release
APK; install with your system package installer after allowing your chosen source
to install applications. Turn that permission off afterwards if desired. Future
updates require the same application ID and signing key. Debug/QA builds have a
separate `.qa` application ID and must never be published as production packages.

Camera, microphone and location are requested only when the corresponding feature
needs them. File uploads use the system picker. Web authentication uses secure
cookies on the shared origin. Stripe checkout opens in the browser. Background
calls/notifications and browser-generated blob downloads need additional device
validation; the browser/PWA remains available for these workflows.

Direct APK installation is not guaranteed to be a single-step flow everywhere.
Android developer-verification protections began rolling out in selected regions
in September 2026 and expand in 2027. Installation may require additional user
steps or a verified developer, depending on device, region and distribution flow.
No paid verification or store account is activated by this project. The HTTPS PWA
is the free alternative. Follow the [current Android guidance](https://developer.android.com/developer-verification).

## iPhone and iPad

1. Open the live TOGETHER HTTPS website in Safari.
2. Tap Share, then Add to Home Screen.
3. Where shown, enable Open as Web App and tap Add.
4. Open TOGETHER from the Home Screen and sign in to your existing account.

The manifest and Apple touch icons supply the app name and branding. iOS controls
its launch screen; no unsupported universal splash-screen promise is made. Online
features require a connection; the service worker provides an offline fallback.

There is no universally installable GitHub IPA. Native App Store/TestFlight or
other Apple distribution requires its own signing, provisioning and applicable
Apple program/distribution requirements. No membership is purchased. Safari PWA
installation is the supported zero-cost route.

## Hosting

A healthy public HTTPS backend, persistent PostgreSQL, durable media storage and
real verification/password-reset e-mail are required. The same origin is baked
into every production client. Localhost addresses point to the downloader's own
computer and are rejected by production packaging. GitHub Releases/Pages do not
supply the application's database or backend.
