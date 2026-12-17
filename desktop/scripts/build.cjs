#!/usr/bin/env node
// Build on each target OS: win | mac | linux. Explicit --qa allows loopback.
// A normal build requires TOGETHER_APP_URL with a healthy public HTTPS backend.
// Installers stay in desktop/dist until startup and installation are verified.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const DESKTOP = path.resolve(__dirname, "..");
const OUT = path.join(DESKTOP, "dist");
const pkg = require(path.join(DESKTOP, "package.json"));

const { validateAppUrl, probeBackend } = require("../../scripts/lib/release-url.cjs");
const qa = process.argv.includes("--qa");
const target = process.argv[2] ?? "win";
if (!["win", "mac", "linux", "dir"].includes(target)) {
  console.error("Usage: node scripts/build.cjs win|mac|linux|dir");
  process.exit(1);
}
if (target === "mac" && process.platform !== "darwin") {
  console.error("macOS builds need a Mac (Apple's tools for signing and disk images only run there). The configuration is ready: run this on a Mac.");
  process.exit(1);
}

const configure = process.argv.includes('--configure');
if (configure && qa) throw new Error('Choose a release connection-setup build OR a QA build.');
const appUrl = configure ? null : validateAppUrl(process.env.TOGETHER_APP_URL, { qa });
if (target === "linux" && process.platform !== "linux") throw new Error("Build Linux packages on Linux.");
if (target === "win" && process.platform !== "win32") throw new Error("Build Windows packages on Windows.");
// Only a real address enables updates ("" must stay null, not become "/").
const rawUpdateUrl = (process.env.TOGETHER_UPDATE_URL || "").trim();
const updateUrl = rawUpdateUrl ? rawUpdateUrl.replace(/\/?$/, "/") : null;
if (updateUrl && !/^https:\/\//.test(updateUrl)) {
  console.error(`TOGETHER_UPDATE_URL must be an https address (got ${updateUrl}).`);
  process.exit(1);
}
const u = appUrl ? new URL(appUrl) : null;
const local = u && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
if (u && u.protocol !== "https:" && !local) {
  console.error(`TOGETHER_APP_URL must be https (got ${appUrl}).`);
  process.exit(1);
}
if (qa) console.warn(`! This build opens ${appUrl}: fine for testing on this computer. For a release, set TOGETHER_APP_URL to your https address.`);
if (!updateUrl) console.warn("! TOGETHER_UPDATE_URL is not set: this build won't update itself (\"Check for updates\" will say so).");
if (!process.env.CSC_LINK) console.warn("! No code-signing certificate (CSC_LINK): Windows SmartScreen will warn about an unknown publisher.");

fs.writeFileSync(path.join(DESKTOP, "app-config.json"), JSON.stringify({ appUrl, updateUrl, qa, configure, builtAt: new Date().toISOString() }, null, 2));

const config = {
  appId: "app.together.desktop",
  productName: "TOGETHER",
  copyright: "TOGETHER",
  directories: { output: "dist", buildResources: "build" },
  files: ["main.cjs", "preload.cjs", "config.cjs", "connection.cjs", "connect.html", "connect.css", "connect.js", "app-config.json", "splash.html", "offline.html", "offline.js", "build/icon.png", "package.json"],
  asar: true,
  // Electron fuses, flipped in the packaged executable:
  //   • cookies (the sign-in session) are encrypted with the OS key store (DPAPI / Keychain)
  //   • the app can't be started as plain Node.js, take NODE_OPTIONS or a debugger port
  //   • only the packaged app.asar is loaded, and its integrity is checked
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  win: {
    target: target === "dir" ? [{ target: "dir", arch: ["x64"] }] : [{ target: "nsis", arch: ["x64"] }],
    icon: "build/icon.png",
    legalTrademarks: "TOGETHER",
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    perMachine: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "TOGETHER",
    runAfterFinish: false,
    deleteAppDataOnUninstall: false,
    artifactName: "TOGETHER-Setup.${ext}",
  },
  mac: {
    target: [{ target: "dmg", arch: [process.env.TOGETHER_ARCH || process.arch] }],
    icon: "build/icon.png",
    category: "public.app-category.social-networking",
    hardenedRuntime: true,
    notarize: !!(process.env.APPLE_ID && process.env.APPLE_TEAM_ID),
  },
  dmg: { artifactName: "TOGETHER-macOS-${arch}.${ext}" },
  linux: {
    target: [{ target: "AppImage", arch: ["x64"] }, { target: "deb", arch: ["x64"] }],
    icon: "build/icon.png", category: "Network", executableName: "together", syncDesktopName: true,
    maintainer: "TOGETHER maintainers", artifactName: "TOGETHER-Linux.${ext}",
    desktop: { entry: { Name: "TOGETHER", Comment: pkg.description, Categories: "Network;Chat;" } },
  },
  publish: updateUrl ? [{ provider: "generic", url: updateUrl }] : null,
};

(async () => {
  // Always package the current brand, including splash/offline artwork.
  require("node:child_process").execFileSync(process.execPath, [path.join(DESKTOP, "..", "scripts", "gen-icons.mjs")], { cwd: path.join(DESKTOP, ".."), stdio: "inherit", windowsHide: true });
  if (!qa && appUrl) await probeBackend(appUrl);
  const builder = require("electron-builder");
  const platform = target === "mac" ? builder.Platform.MAC : target === "linux" ? builder.Platform.LINUX : builder.Platform.WINDOWS;
  if (path.dirname(OUT) !== DESKTOP || path.basename(OUT) !== "dist") throw new Error("Unsafe output path");
  fs.rmSync(OUT, { recursive: true, force: true });
  await builder.build({ targets: platform.createTarget(), config, publish: "never" });

  if (target === "dir") {
    console.log(`✓ Unpacked app: ${path.join(OUT, target === "mac" ? "mac" : "win-unpacked")}`);
    return;
  }

  // Packaging does not publish to the website or to GitHub. Test before releasing.
  const assets = fs.readdirSync(OUT).filter(file => /\.(exe|dmg|AppImage|deb)$/.test(file)).map(file => {
    const buffer = fs.readFileSync(path.join(OUT, file));
    return { file, size: buffer.length, sha256: crypto.createHash("sha256").update(buffer).digest("hex") };
  });
  if (!assets.length) throw new Error("The build produced no installer");
  fs.writeFileSync(path.join(OUT, "build-info.json"), JSON.stringify({ version: pkg.version, appUrl, qa, configure,
    platform: process.platform, arch: process.env.TOGETHER_ARCH || process.arch, builtAt: new Date().toISOString(),
    startupTested: false, assets }, null, 2));
  console.log(`Built ${assets.length} package(s) in ${OUT}; no website files or releases published.`);

})().catch((e) => {
  console.error("Build failed:", e?.message ?? e);
  process.exit(1);
});
