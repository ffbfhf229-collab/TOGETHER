// Which TOGETHER server the desktop app opens, and where updates come from.
//
// Order: TOGETHER_URL environment variable (development) → app-config.json
// written into the package at build time (scripts/build.cjs) → local server.
const fs = require("node:fs");
const path = require("node:path");

function readBuildConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "app-config.json"), "utf8"));
  } catch {
    return {};
  }
}

function normalise(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && LOOPBACK.includes(u.hostname))) {
    throw new Error(`TOGETHER needs an https address (got ${u.origin}). Plain http is only allowed for localhost.`);
  }
  return u.origin;
}

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
const build = readBuildConfig();
// An installed build opens the server it was built for. TOGETHER_URL may
// override that during development, and in an installed build only with a
// local test server (so a stray environment variable can't point it elsewhere).
function override() {
  const value = process.env.TOGETHER_URL;
  if (!value) return null;
  let packaged = false;
  try {
    packaged = require("electron").app.isPackaged;
  } catch {
    packaged = false;
  }
  if (!packaged) return value;
  try {
    return LOOPBACK.includes(new URL(value).hostname) ? value : null;
  } catch {
    return null;
  }
}
const chosen = override() || build.appUrl;
const appUrl = chosen ? normalise(chosen) : (build.configure ? null : "http://localhost:3000");
/** Generic update feed (folder with latest.yml + installers), or null when updates aren't configured. */
const updateUrl = /^https:\/\//.test(build.updateUrl || "") ? build.updateUrl : null;

module.exports = { appUrl, updateUrl, builtAt: build.builtAt || null };
