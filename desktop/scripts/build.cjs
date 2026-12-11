#!/usr/bin/env node
// Builds the TOGETHER desktop app and publishes the installer to the website's
// download folder (04_APP/public/downloads/desktop) with a releases.json that
// the Download page reads. Nothing is listed there unless a build succeeded.
//
//   node scripts/build.cjs win     Windows installer (NSIS, .exe)
//   node scripts/build.cjs mac     macOS disk image (.dmg) — must run on a Mac
//   node scripts/build.cjs dir     unpacked app for testing, no installer
//
// Environment:
//   TOGETHER_APP_URL     the TOGETHER server the app opens (https; default: APP_URL from .env.local)
//   TOGETHER_UPDATE_URL  optional update feed (a public folder that will hold latest.yml + installers)
//   CSC_LINK / CSC_KEY_PASSWORD   optional code-signing certificate (Windows .pfx / macOS .p12)
//   APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID   optional macOS notarisation
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const DESKTOP = path.resolve(__dirname, "..");
const APP = path.resolve(DESKTOP, "..");
const OUT = path.join(DESKTOP, "dist");
const PUBLISH = path.join(APP, "public", "downloads", "desktop");
const pkg = require(path.join(DESKTOP, "package.json"));

const target = process.argv[2] ?? "win";
if (!["win", "mac", "dir"].includes(target)) {
  console.error("Usage: node scripts/build.cjs win|mac|dir");
  process.exit(1);
}
if (target === "mac" && process.platform !== "darwin") {
  console.error("macOS builds need a Mac (Apple's tools for signing and disk images only run there). The configuration is ready: run this on a Mac.");
  process.exit(1);
}

function envFileValue(key) {
  try {
    const text = fs.readFileSync(path.join(APP, ".env.local"), "utf8");
    const m = text.match(new RegExp(`^${key}=(.*)$`, "m"));
    return m ? m[1].trim() : "";
  } catch {
    return "";
  }
}

const appUrl = (process.env.TOGETHER_APP_URL || envFileValue("APP_URL") || "http://localhost:3000").replace(/\/$/, "");
// Only a real address enables updates ("" must stay null, not become "/").
const rawUpdateUrl = (process.env.TOGETHER_UPDATE_URL || "").trim();
const updateUrl = rawUpdateUrl ? rawUpdateUrl.replace(/\/?$/, "/") : null;
if (updateUrl && !/^https:\/\//.test(updateUrl)) {
  console.error(`TOGETHER_UPDATE_URL must be an https address (got ${updateUrl}).`);
  process.exit(1);
}
const u = new URL(appUrl);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
if (u.protocol !== "https:" && !local) {
  console.error(`TOGETHER_APP_URL must be https (got ${appUrl}).`);
  process.exit(1);
}
if (local) console.warn(`! This build opens ${appUrl}: fine for testing on this computer. For a release, set TOGETHER_APP_URL to your https address.`);
if (!updateUrl) console.warn("! TOGETHER_UPDATE_URL is not set: this build won't update itself (\"Check for updates\" will say so).");
if (!process.env.CSC_LINK) console.warn("! No code-signing certificate (CSC_LINK): Windows SmartScreen will warn about an unknown publisher.");

fs.writeFileSync(path.join(DESKTOP, "app-config.json"), JSON.stringify({ appUrl, updateUrl, builtAt: new Date().toISOString() }, null, 2));

const config = {
  appId: "app.together.desktop",
  productName: "TOGETHER",
  copyright: "TOGETHER",
  directories: { output: "dist", buildResources: "build" },
  files: ["main.cjs", "preload.cjs", "config.cjs", "app-config.json", "splash.html", "offline.html", "offline.js", "build/icon.png", "package.json"],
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
    oneClick: true,
    perMachine: false,
    createDesktopShortcut: "always",
    createStartMenuShortcut: true,
    shortcutName: "TOGETHER",
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    artifactName: "TOGETHER-Setup-${version}.${ext}",
  },
  mac: {
    target: [{ target: "dmg", arch: ["x64", "arm64"] }],
    icon: "build/icon.png",
    category: "public.app-category.social-networking",
    hardenedRuntime: true,
    notarize: !!(process.env.APPLE_ID && process.env.APPLE_TEAM_ID),
  },
  dmg: { artifactName: "TOGETHER-${version}-${arch}.${ext}" },
  publish: updateUrl ? [{ provider: "generic", url: updateUrl }] : null,
};

(async () => {
  const builder = require("electron-builder");
  const platform = target === "mac" ? builder.Platform.MAC : builder.Platform.WINDOWS;
  fs.rmSync(OUT, { recursive: true, force: true });
  await builder.build({ targets: platform.createTarget(), config, publish: "never" });

  if (target === "dir") {
    console.log(`✓ Unpacked app: ${path.join(OUT, target === "mac" ? "mac" : "win-unpacked")}`);
    return;
  }

  // Publish to the website's download folder, with checksums.
  fs.mkdirSync(PUBLISH, { recursive: true });
  const installers = fs.readdirSync(OUT).filter((f) => /\.(exe|dmg)$/.test(f));
  if (!installers.length) throw new Error("the build produced no installer");
  const manifestFile = path.join(PUBLISH, "releases.json");
  let manifest = {};
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  } catch {
    manifest = {};
  }
  for (const f of installers) {
    const buf = fs.readFileSync(path.join(OUT, f));
    fs.copyFileSync(path.join(OUT, f), path.join(PUBLISH, f));
    const entry = {
      file: f,
      size: buf.length,
      sha256: crypto.createHash("sha256").update(buf).digest("hex"),
      version: pkg.version,
      builtAt: new Date().toISOString(),
      signed: !!process.env.CSC_LINK,
    };
    if (f.endsWith(".exe")) manifest.windows = entry;
    else manifest[f.includes("arm64") ? "macArm64" : "macX64"] = entry;
    console.log(`✓ ${f} (${(buf.length / 1048576).toFixed(1)} MB) → public/downloads/desktop/`);
  }
  // Update feed files: only with TOGETHER_UPDATE_URL. Without it, stale feed files are removed
  // so nothing on the website looks like an update channel.
  for (const f of fs.readdirSync(PUBLISH).filter((f) => /^latest.*\.yml$|\.blockmap$/.test(f))) {
    if (!updateUrl) fs.rmSync(path.join(PUBLISH, f));
  }
  if (updateUrl) {
    for (const f of fs.readdirSync(OUT).filter((f) => /^latest.*\.yml$|\.blockmap$/.test(f))) {
      fs.copyFileSync(path.join(OUT, f), path.join(PUBLISH, f));
    }
  }
  manifest.version = pkg.version;
  manifest.updatedAt = new Date().toISOString();
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
  console.log("✓ releases.json updated: the Download page now offers this build.");
})().catch((e) => {
  console.error("Build failed:", e?.message ?? e);
  process.exit(1);
});
