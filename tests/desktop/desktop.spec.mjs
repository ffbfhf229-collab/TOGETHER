// Tests for the TOGETHER desktop app (desktop/), with Playwright's Electron driver.
//
//   npm run test:desktop      (part of npm run test:ui as well)
//
// 1–2 drive the app's own code (desktop/main.cjs) in Electron against the test
//     server: window, desktop bridge, menu, link rules, offline page.
// 3   checks the packaged app that the installer ships (desktop/dist/win-unpacked,
//     from `npm run desktop:build:win`): its security fuses, and that it starts
//     and opens the configured server. That build refuses debugger attachment
//     (a fuse), so it's started as a normal process and observed from the server.
//
// Nothing here opens the system browser: shell.openExternal is replaced by a
// recorder in the test process before any external link is tried.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test, expect, _electron } from "@playwright/test";

// No trailing separator: on Windows Playwright quotes the arguments for cmd.exe, and a
// path ending in a backslash would escape its closing quote (Electron then can't find the app and waits
// behind an error dialog).
const DESKTOP = path.resolve(fileURLToPath(new URL("../../desktop/", import.meta.url)));
const ELECTRON = path.join(
  DESKTOP,
  "node_modules",
  "electron",
  "dist",
  process.platform === "win32" ? "electron.exe" : process.platform === "darwin" ? "Electron.app/Contents/MacOS/Electron" : "electron",
);
const PACKAGED = process.env.TOGETHER_PACKAGED_EXE || (process.platform === "win32"
  ? path.join(DESKTOP, "dist", "win-unpacked", "TOGETHER.exe")
  : process.platform === "darwin"
    ? path.join(DESKTOP, "dist", process.arch === "arm64" ? "mac-arm64" : "mac", "TOGETHER.app", "Contents", "MacOS", "TOGETHER")
    : path.join(DESKTOP, "dist", "linux-unpacked", "together"));
const RESOURCES = process.platform === "darwin" ? path.resolve(path.dirname(PACKAGED), "../Resources") : path.join(path.dirname(PACKAGED), "resources");
const VERSION = JSON.parse(fs.readFileSync(path.join(DESKTOP, "package.json"), "utf8")).version;

test.describe.configure({ mode: "serial" });

const profiles = [];
function profile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "together-desktop-test-"));
  profiles.push(dir);
  return dir;
}
test.afterAll(() => {
  for (const dir of profiles) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
      /* Windows may still hold a file for a moment; it's in the temp folder */
    }
  }
});

/** The environment for the app: no inherited "run as Node" switch (set when tests run inside another Electron app). */
function appEnv(url, userData) {
  const env = { ...process.env, TOGETHER_URL: url, TOGETHER_USER_DATA: userData };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

async function launch(url) {
  return _electron.launch({ executablePath: ELECTRON, args: [DESKTOP], env: appEnv(url, profile()), timeout: 60_000 });
}

/** The window whose address matches (the splash window comes first). */
async function windowAt(app, match) {
  const ok = typeof match === "string" ? (u) => u.startsWith(match) : match;
  await expect.poll(() => app.windows().some((w) => ok(w.url())), { timeout: 90_000 }).toBe(true);
  return app.windows().find((w) => ok(w.url()));
}

const openWindows = (app) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed())
      .map((w) => ({ visible: w.isVisible(), url: w.webContents.getURL() })),
  );

async function freePort() {
  const srv = http.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

test("opens TOGETHER in its own window, with menu and safe links", async ({ baseURL }) => {
  test.skip(!fs.existsSync(ELECTRON), "Electron isn't installed: run `npm install` in desktop/ first.");
  const app = await launch(baseURL);
  try {
    const win = await windowAt(app, baseURL);
    await win.waitForLoadState("domcontentloaded");

    // The splash has closed; one visible window shows TOGETHER.
    await expect.poll(async () => (await openWindows(app)).filter((w) => w.visible).map((w) => w.url.startsWith(baseURL)), { timeout: 30_000 }).toEqual([true]);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible())?.getTitle())).toMatch(/TOGETHER/);

    // The page knows it's in the desktop app, and has no Node.js access.
    const page = await win.evaluate(() => ({
      desktop: window.togetherDesktop ?? null,
      ua: navigator.userAgent,
      require: typeof window.require,
      process: typeof window.process,
      notifications: Notification.permission,
    }));
    expect(page.desktop).toEqual({ isDesktop: true, platform: process.platform });
    expect(page.ua).toContain(`TOGETHER-Desktop/${VERSION}`);
    expect(page.require).toBe("undefined");
    expect(page.process).toBe("undefined");
    expect(page.notifications).toBe("granted"); // allowed for TOGETHER's own address only

    // Application menu.
    const menu = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().items.map((i) => ({ label: i.label, items: (i.submenu?.items ?? []).map((s) => s.label) })),
    );
    expect(menu.map((m) => m.label)).toEqual(expect.arrayContaining(["File", "Edit", "Go", "View", "Window", "Help"]));
    expect(menu.find((m) => m.label === "Go").items).toEqual(expect.arrayContaining(["Home", "Discover", "Clubs", "Messages", "Notifications"]));
    expect(menu.find((m) => m.label === "Help").items).toContain("Check for updates…");

    // Go → Discover opens that page in the window (or its sign-in step).
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((i) => i.label === "Go").submenu.items.find((i) => i.label === "Discover").click());
    await expect.poll(() => decodeURIComponent(win.url()), { timeout: 60_000 }).toContain("/discover");

    // External links go to the system browser (recorded here), never into the app window.
    const stubbed = await app.evaluate(({ shell }) => {
      globalThis.__opened = [];
      try {
        shell.openExternal = async (url) => {
          globalThis.__opened.push(url);
        };
      } catch {
        return false;
      }
      return String(shell.openExternal).includes("__opened");
    });
    test.skip(!stubbed, "can't intercept shell.openExternal in this Electron version; skipped so no real browser opens");

    await win.evaluate(() => {
      location.href = "https://example.com/elsewhere";
    });
    await expect.poll(() => app.evaluate(() => globalThis.__opened), { timeout: 15_000 }).toContain("https://example.com/elsewhere");
    expect(win.url().startsWith(baseURL)).toBe(true);

    const opened = await win.evaluate(() => window.open("https://example.org/new-window"));
    expect(opened).toBeNull();
    await expect.poll(() => app.evaluate(() => globalThis.__opened), { timeout: 15_000 }).toContain("https://example.org/new-window");

    // Links that would run something else are ignored altogether.
    await win.evaluate(() => window.open("file:///C:/Windows/System32/calc.exe"));
    await win.waitForTimeout(500);
    expect(await app.evaluate(() => globalThis.__opened)).not.toContain("file:///C:/Windows/System32/calc.exe");

    // A TOGETHER link that asks for a new window stays in the same window.
    await win.evaluate((url) => window.open(url, "_blank"), `${baseURL}/clubs`);
    await expect.poll(() => decodeURIComponent(win.url()), { timeout: 60_000 }).toContain("/clubs");
    expect((await openWindows(app)).length).toBe(1);
  } finally {
    await app.close();
  }
});

test("shows a retry page when the server can't be reached, and recovers", async () => {
  test.skip(!fs.existsSync(ELECTRON), "Electron isn't installed: run `npm install` in desktop/ first.");
  const port = await freePort(); // nothing listens here yet
  const url = `http://127.0.0.1:${port}`;
  const app = await launch(url);
  let server = null;
  try {
    const win = await windowAt(app, (u) => u.startsWith("file://") && u.includes("offline.html"));
    await expect(win.getByRole("heading", { name: /Can['’]t reach TOGETHER/ })).toBeVisible();
    await expect(win.locator("#where")).toHaveText(`127.0.0.1:${port}`);
    expect((await openWindows(app)).filter((w) => w.visible).length).toBe(1); // the splash is gone

    // The server comes back: "Try again" loads TOGETHER.
    server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<!doctype html><title>TOGETHER test server</title><h1>Back online</h1>");
    });
    await new Promise((r) => server.listen(port, "127.0.0.1", r));
    await win.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => win.url(), { timeout: 30_000 }).toBe(`${url}/home`);
    await expect(win.getByRole("heading", { name: "Back online" })).toBeVisible();
  } finally {
    await app.close();
    server?.close();
  }
});

test("installed build: hardened, and opens the configured server", async () => {
  test.skip(!fs.existsSync(PACKAGED), "No packaged Windows build: run `npm run desktop:build:win` first.");

  // Security fuses written into TOGETHER.exe by electron-builder (desktop/scripts/build.cjs).
  const { getCurrentFuseWire, FuseV1Options } = createRequire(path.join(DESKTOP, "package.json"))("@electron/fuses");
  const wire = await getCurrentFuseWire(PACKAGED);
  const ENABLE = 49;
  const DISABLE = 48;
  expect(wire[FuseV1Options.EnableCookieEncryption]).toBe(ENABLE);
  expect(wire[FuseV1Options.RunAsNode]).toBe(DISABLE);
  expect(wire[FuseV1Options.EnableNodeOptionsEnvironmentVariable]).toBe(DISABLE);
  expect(wire[FuseV1Options.EnableNodeCliInspectArguments]).toBe(DISABLE);
  expect(wire[FuseV1Options.OnlyLoadAppFromAsar]).toBe(ENABLE);
  if (process.platform !== "linux") expect(wire[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(ENABLE);

  // The configuration baked into the package: an https update feed or none at all (never a stray path).
  const asar = createRequire(path.join(DESKTOP, "package.json"))("@electron/asar");
  const baked = JSON.parse(asar.extractFile(path.join(RESOURCES, "app.asar"), "app-config.json").toString("utf8"));
  expect(baked.updateUrl === null || /^https:\/\//.test(baked.updateUrl)).toBe(true);
  // Either the https server it was built for, or none plus the first-start connection screen
  // (`--configure`, used while no production address exists). Never a half-set value.
  if (baked.configure === true) expect(baked.appUrl).toBeNull();
  else expect(typeof baked.appUrl).toBe("string");

  // Start it like the Start-menu shortcut would, pointed at a local test server, and watch what it asks for.
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ path: req.url, ua: req.headers["user-agent"] ?? "" });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><title>TOGETHER smoke test</title><h1>ok</h1>");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const child = spawn(PACKAGED, [], { env: appEnv(url, profile()), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let diagnostics = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { diagnostics = (diagnostics + chunk).slice(-6000); });
  try {
    await expect
      .poll(() => {
        if (child.exitCode !== null) throw new Error(`Packaged client exited (${child.exitCode}): ${diagnostics}`);
        return seen.find((r) => r.path === "/home")?.ua ?? "";
      }, { timeout: 60_000, message: "the installed app should open /home on the configured server" })
      .toContain(`TOGETHER-Desktop/${VERSION}`);
    expect(child.exitCode).toBeNull(); // still running
  } finally {
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      else child.kill();
    } catch {
      child.kill();
    }
    server.close();
  }
});
