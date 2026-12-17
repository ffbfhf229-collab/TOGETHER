# TOGETHER

Find friends, teammates, clubs, communities and events. TOGETHER brings the feed,
discovery, messaging, voice/video calls and activity planning into one shared platform.

**Release status:** v1.0.0 is being prepared. No production installer has been
published yet. A shared, publicly reachable backend is still required. Local QA
packages are not public releases and cannot connect other people to this computer.
Backend setup targets Render Free, Neon Free PostgreSQL, Firebase Authentication
Spark and Cloudinary Free private media, with no card or paid upgrades. See the [current deployment
status](TOGETHER_ZERO_COST_LAUNCH_REPORT.md) and [setup guide](DEPLOY_RENDER.md).

[Releases](https://github.com/ffbfhf229-collab/TOGETHER/releases) ·
[Installation](docs/INSTALLATION.md) · [Build and release](docs/RELEASING.md) ·
[Release notes](docs/RELEASE_NOTES_v1.0.0.md)

![TOGETHER desktop feed](docs/screenshots/feed-desktop.png)

Screenshots show the real application with a clearly labeled demo account in an
isolated test database. They contain no production members or private user data.

## Download and install

Downloads from public GitHub Releases are free and do not require a GitHub account.
Use only assets actually attached to a published release. There are no App Store,
Google Play or universal iPhone IPA downloads in this repository.

| Platform | Intended release asset | Installation |
|---|---|---|
| Windows 10/11, x64 | `TOGETHER-Windows-x64.exe` | Run the per-user installer; remove through Settings → Apps. |
| macOS 13+, Apple Silicon | `TOGETHER-macOS-arm64.dmg` | Open the image, drag TOGETHER to Applications. |
| macOS 13+, Intel | `TOGETHER-macOS-x64.dmg` | Use the Intel image; drag TOGETHER to Applications. |
| Linux x64 | `TOGETHER-Linux.AppImage` | Make executable and run on a supported distribution with FUSE 2. |
| Debian/Ubuntu x64 | `TOGETHER-Linux.deb` | Install with `sudo apt install ./TOGETHER-Linux.deb`. |
| Android 11+ | `TOGETHER-Android.apk` | Verify its checksum and signature; permit installation from your download source. |
| iPhone/iPad | PWA at the live HTTPS website | Safari → Share → Add to Home Screen. |

These are planned asset names, not claims that packages are already released.
Windows/macOS packages currently have no purchased publisher certificates.
Android uses a persistent self-managed signing key for release updates. See the
[platform limitations](docs/INSTALLATION.md), including Android verification rules.

<img src="docs/screenshots/feed-mobile.png" width="300" alt="TOGETHER mobile feed with bottom navigation">

## One platform, shared accounts

All clients open the same HTTPS TOGETHER application and use its authentication,
API, PostgreSQL database and realtime events. The desktop and Android clients do
not create separate social networks or local user databases. Account sessions
remain separate on each device. Internet access is required for social features;
the PWA provides an offline fallback, not an offline copy of private messages.

The responsive PWA already includes a web manifest, service worker, standalone
mode, iOS icons, touch navigation and a retry page. Installation requires HTTPS.
GitHub Releases distributes clients. GitHub Pages cannot run this backend.

## Develop locally

This repository root is the original project's `04_APP` directory. Install Node.js
24 LTS, clone this repository, then run:

```sh
npm ci
npm run together
```

On Windows you can also run `START_TOGETHER.bat`. The launcher generates local
secrets, starts the bundled PostgreSQL, migrates it, and opens localhost. This
starts a local development/self-hosted instance, not the public shared platform.

```sh
npm run together:dev
npm run release:check
npm ci --prefix desktop
```

Detailed feature documentation, configuration and development commands are in
[DEVELOPMENT.md](docs/DEVELOPMENT.md). Paths there retain the original `04_APP`
workspace layout. Deployment guidance is in [DEPLOY_RENDER.md](DEPLOY_RENDER.md).

## Technology

Next.js 16 · React 19 · TypeScript · Tailwind CSS · PostgreSQL 18 with row-level
security · HTTP-only cookie sessions · SSE realtime · private media storage ·
Electron desktop clients · Android WebView client · installable PWA.

Registration, profiles, interests, feed, posts, clubs, communities, messaging,
discovery and configured subscriptions remain part of the existing application.
The Shop sells profile cosmetics for Coins, a server-side ledger. Members earn
Coins from Daily, Weekly, Special, Community and Limited-time quests, and from
plan rewards that the owner sets (off until set). The Feedback Center takes bug
reports and ideas and tracks each one from Received to Completed or Declined.
The owner console (`together-admin`, packaged as `TOGETHER-ADMIN`) is a separate
private app for moderation, the economy, feedback and audit logs.
Firebase sends account verification and reset emails through the server. Payments
and other email notifications require their respective configuration.

## Build and release safety

Tag workflows build on Windows, Intel/Apple Silicon Macs, Linux and Android.
They test source, desktop startup, package payloads, and Android emulator startup
before creating a **draft** release. Publishing is a separate owner action after
review. QA packages are rejected by release collection. Checksums accompany a
verified release; generated installers, SDKs, keys and databases stay out of Git.

Workflows run only in this public repository, on standard GitHub-hosted runners,
without paid runners, caches, trials or signing memberships. Artifacts expire
after one day. See [GitHub runner documentation](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
and [release limits](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases).

## Security and production readiness

Never commit `.env.local`, database backups, signing keys, uploads or credentials.
Do not file public issues containing private data. Production backend provisioning,
persistent database/media storage, real e-mail, backups, operator details and the
remaining launch checks in [the production report](TOGETHER_PRODUCTION_LAUNCH_REPORT.md)
must be completed before opening registration to the public.

## Licensing

Public source access and free application downloads do not grant an open-source
license. No project-wide license has been selected; existing rights are reserved.
Third-party components retain their own licenses. The dependency lockfiles record
the packages used for each build.
