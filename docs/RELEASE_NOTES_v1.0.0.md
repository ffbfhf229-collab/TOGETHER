# TOGETHER v1.0.0

Release candidate notes. These notes describe the intended first release; no
production installer is published while the backend and platform checks remain
incomplete. The draft must be reviewed before publication.

TOGETHER connects people through profiles, shared interests, posts, clubs,
communities, events, discovery and messaging. All clients use the same platform
and user accounts. Subscription features remain available when configured.

## Distributions

Windows x64 EXE; separate Intel and Apple Silicon macOS DMGs; Linux x64 AppImage
and Debian package; signed Android APK. iPhone/iPad use the Safari-installed PWA.
Only assets actually built, inspected and startup-tested belong in a release.

## Verification

Source checks cover types, lint, storage, API journeys, desktop/mobile browser
journeys and the production web build. Desktop tests cover sandboxing, navigation,
external links, offline recovery and packaged startup. CI checks Windows install
and uninstall, mounted DMG payloads, extracted Linux packages, and Android emulator
install/start/uninstall. SHA256SUMS.txt and release-evidence.json accompany a
verified draft. QA files are never valid production release assets.

## Limitations

Public backend hosting is configured independently. Persistent storage, e-mail,
production safeguards and operator information are release prerequisites. Windows
and macOS publisher signing/notarization are not purchased. Android APK rules vary
by device and region. Android background behavior, calls and downloads still need
physical-device review. There is no universal iPhone IPA download.

Downloads are free from public GitHub Releases and require no GitHub account.
