// TOGETHER desktop app (Electron main process).
//
// The window shows the TOGETHER web app from its server (config.cjs), in a
// sandboxed, persistent session of its own:
//   • only TOGETHER's own pages (and Stripe's hosted checkout) open inside the
//     app; every other link opens in the system browser
//   • web content gets no Node.js access; permissions (notifications, camera
//     and microphone for calls, location) only for TOGETHER's own address
//   • the session cookie lives in Chromium's cookie store, encrypted by the
//     operating system (DPAPI on Windows, Keychain on macOS)
//   • updates install themselves only from a configured feed (electron-updater);
//     without one, the app compares its version with the builds the TOGETHER
//     server lists (/api/releases) and points to the Download page
const { app, BrowserWindow, Menu, shell, dialog, session, nativeTheme, net, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const config = require("./config.cjs");
const { validateOrigin, readConnection } = require('./connection.cjs');
if (process.env.TOGETHER_USER_DATA) app.setPath('userData', process.env.TOGETHER_USER_DATA);
let appUrl = config.appUrl || readConnection(app.getPath('userData'));
const updateUrl = config.updateUrl;
const connectPage = path.join(__dirname, 'connect.html');
const connectHref = require('node:url').pathToFileURL(connectPage).href;

const APP_ID = "app.together.desktop";
let ORIGIN = appUrl ? new URL(appUrl).origin : null;
// Stripe's hosted payment pages may open inside the app; they send the member back to TOGETHER.
const IN_APP_ORIGINS = new Set([...(ORIGIN ? [ORIGIN] : []), "https://checkout.stripe.com", "https://billing.stripe.com"]);
const PERMISSIONS = new Set(["notifications", "media", "geolocation", "fullscreen", "clipboard-sanitized-write"]);
const isMac = process.platform === "darwin";

let main = null;
let splash = null;

// A separate profile folder (tests, or a second account side by side). Set
// before the single-instance lock, which belongs to the profile folder.
if (process.env.TOGETHER_USER_DATA) app.setPath("userData", process.env.TOGETHER_USER_DATA);

// A second start (e.g. the desktop shortcut clicked again) focuses the open window.
const primary = app.requestSingleInstanceLock();
if (!primary) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!main) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  });
}

if (process.platform === "win32") app.setAppUserModelId(APP_ID); // needed for Windows notifications

/* ─── window state ─────────────────────────────────────────────────────── */

const stateFile = () => path.join(app.getPath("userData"), "window-state.json");
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    if (Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
  } catch {
    /* first start */
  }
  return { width: 1320, height: 860 };
}
function saveState(win) {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch {
    /* not critical */
  }
}

/* ─── link safety ──────────────────────────────────────────────────────── */

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
function openOutside(url) {
  try {
    const u = new URL(url);
    if (["https:", "http:", "mailto:"].includes(u.protocol)) void shell.openExternal(u.href);
  } catch {
    /* ignore malformed links */
  }
}
const isAppPage = (url) => !!ORIGIN && originOf(url) === ORIGIN;
const offlinePage = (failedUrl) =>
  `file://${path.join(__dirname, "offline.html").replace(/\\/g, "/")}?url=${encodeURIComponent(isAppPage(failedUrl) ? failedUrl : appUrl)}`;

function guard(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isAppPage(url)) main?.loadURL(url);
    else openOutside(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    // Local recovery pages can only be opened by the main process.
    if (!IN_APP_ORIGINS.has(originOf(url))) {
      event.preventDefault();
      openOutside(url);
    }
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

function hardenSession(ses) {
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(!!ORIGIN && PERMISSIONS.has(permission) && originOf(details.requestingUrl ?? wc.getURL()) === ORIGIN);
  });
  // Electron passes the origin in URL form ("http://host:port/"), so compare normalised origins.
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => !!ORIGIN && PERMISSIONS.has(permission) && originOf(requestingOrigin) === ORIGIN);
}

/* ─── windows ──────────────────────────────────────────────────────────── */

function createSplash() {
  splash = new BrowserWindow({
    width: 360,
    height: 300,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    show: true,
    skipTaskbar: false,
    alwaysOnTop: false,
    icon: path.join(__dirname, "build", "icon.png"),
    title: "TOGETHER",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  splash.loadFile(path.join(__dirname, "splash.html"));
  splash.on("closed", () => (splash = null));
}

function createMain() {
  const state = loadState();
  const ses = session.fromPartition("persist:together");
  hardenSession(ses);
  ses.setUserAgent(`${ses.getUserAgent()} TOGETHER-Desktop/${app.getVersion()}`);

  main = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: "TOGETHER",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#121116" : "#f8f7fb",
    icon: path.join(__dirname, "build", "icon.png"),
    autoHideMenuBar: false,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
    },
  });
  if (state.maximized) main.maximize();
  // Link and navigation rules are attached to every web contents in "web-contents-created" below.

  let shown = false;
  const reveal = () => {
    if (shown || !main) return;
    shown = true;
    main.show();
    splash?.close();
  };
  main.once("ready-to-show", reveal);
  setTimeout(reveal, 20_000); // never leave the member looking at the splash

  main.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    // -3 is an aborted navigation (e.g. a redirect), not a connection problem.
    if (!isMainFrame || code === -3 || url.startsWith('file:')) return;
    void main.loadURL(offlinePage(url));
    reveal();
  });
  main.webContents.on("page-title-updated", (e, title) => {
    e.preventDefault();
    main.setTitle(title && !title.startsWith("http") ? title : "TOGETHER");
  });
  main.on("close", () => saveState(main));
  main.on("closed", () => (main = null));

  if (appUrl) void main.loadURL(`${appUrl}/home`).catch(() => {});
  else void main.loadFile(connectPage);
}

/* ─── updates ──────────────────────────────────────────────────────────── */

let updater = null;
function setupUpdates() {
  if (!app.isPackaged || !updateUrl) return;
  try {
    ({ autoUpdater: updater } = require("electron-updater"));
    updater.setFeedURL({ provider: "generic", url: updateUrl });
    updater.autoDownload = true;
    updater.on("update-downloaded", async (info) => {
      const { response } = await dialog.showMessageBox(main ?? undefined, {
        type: "info",
        buttons: ["Restart now", "Later"],
        defaultId: 0,
        cancelId: 1,
        title: "Update ready",
        message: `TOGETHER ${info.version} is ready to install.`,
        detail: "Restart TOGETHER to finish the update.",
      });
      if (response === 0) updater.quitAndInstall();
    });
    updater.on("error", (e) => console.warn("[update]", e?.message ?? e));
    void updater.checkForUpdates().catch(() => null);
  } catch (e) {
    console.warn("[update] not available:", e?.message ?? e);
    updater = null;
  }
}

/** 1.2.10 > 1.2.9; ignores anything after a "-" (pre-release tags). */
function newer(a, b) {
  const pa = String(a).split("-")[0].split(".").map(Number);
  const pb = String(b).split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

/** The newest build for this computer that the TOGETHER server offers, or null. */
async function publishedVersion() {
  if (!ORIGIN) throw new Error('Connect to your TOGETHER server first.');
  const key = isMac ? (process.arch === "arm64" ? "macArm64" : "macX64") : "windows";
  const r = await net.fetch(`${ORIGIN}/api/releases`, { cache: "no-store" });
  if (!r.ok) throw new Error(`server answered ${r.status}`);
  const json = await r.json();
  return typeof json?.[key]?.version === "string" ? json[key].version : null;
}

async function offerDownload(version) {
  const { response } = await dialog.showMessageBox(main ?? undefined, {
    type: "info",
    buttons: ["Open download page", "Later"],
    defaultId: 0,
    cancelId: 1,
    title: "Update available",
    message: `TOGETHER ${version} is available.`,
    detail: `You're using ${app.getVersion()}. Download the new version and run it: it replaces this one and keeps you signed in.`,
  });
  if (response === 0) openOutside(`${ORIGIN}/download#desktop`);
}

/** Without an update feed: tell the member once per version when a newer build is published. */
async function quietVersionCheck() {
  if (process.platform === "linux") return;
  if (updater || !app.isPackaged) return;
  try {
    const latest = await publishedVersion();
    if (!latest || !newer(latest, app.getVersion())) return;
    const seenFile = path.join(app.getPath("userData"), "update-notice.json");
    let seen = null;
    try {
      seen = JSON.parse(fs.readFileSync(seenFile, "utf8")).version;
    } catch {
      seen = null;
    }
    if (seen === latest) return;
    fs.writeFileSync(seenFile, JSON.stringify({ version: latest }));
    await offerDownload(latest);
  } catch {
    /* offline or server without /api/releases: try again next start */
  }
}

async function checkForUpdatesNow() {
  if (process.platform === "linux") { openOutside("https://github.com/ffbfhf229-collab/TOGETHER/releases"); return; }
  if (!updater) {
    try {
      const latest = await publishedVersion();
      if (latest && newer(latest, app.getVersion())) return void (await offerDownload(latest));
      await dialog.showMessageBox(main ?? undefined, {
        type: "info",
        title: "Updates",
        message: `TOGETHER ${app.getVersion()} is up to date.`,
        detail: latest ? undefined : "The server doesn't list a desktop download right now.",
      });
    } catch (e) {
      await dialog.showMessageBox(main ?? undefined, { type: "warning", title: "Updates", message: "Couldn't check for updates.", detail: String(e?.message ?? e).slice(0, 200) });
    }
    return;
  }
  try {
    const r = await updater.checkForUpdates();
    const latest = r?.updateInfo?.version;
    if (!latest || latest === app.getVersion()) {
      await dialog.showMessageBox(main ?? undefined, { type: "info", title: "Updates", message: `TOGETHER ${app.getVersion()} is up to date.` });
    } else {
      await dialog.showMessageBox(main ?? undefined, { type: "info", title: "Updates", message: `TOGETHER ${latest} is downloading. You'll be asked to restart when it's ready.` });
    }
  } catch (e) {
    await dialog.showMessageBox(main ?? undefined, { type: "warning", title: "Updates", message: "Couldn't check for updates.", detail: String(e?.message ?? e).slice(0, 200) });
  }
}

/* ─── menu ─────────────────────────────────────────────────────────────── */

function go(pathname) {
  if (!main) createMain();
  if (!appUrl) { void main.loadFile(connectPage); main.show(); return; }
  void main.loadURL(`${appUrl}${pathname}`);
  main.show();
}

function buildMenu() {
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "New post", accelerator: "CmdOrCtrl+N", click: () => go("/create") },
        { type: "separator" },
        { label: "Settings", accelerator: "CmdOrCtrl+,", click: () => go("/settings") },
        { label: "Server connection…", click: () => main?.loadFile(connectPage) },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit", label: "Exit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "Go",
      submenu: [
        { label: "Home", accelerator: "CmdOrCtrl+1", click: () => go("/home") },
        { label: "Discover", accelerator: "CmdOrCtrl+2", click: () => go("/discover") },
        { label: "Friends", accelerator: "CmdOrCtrl+3", click: () => go("/friends") },
        { label: "Activities", accelerator: "CmdOrCtrl+4", click: () => go("/activities") },
        { label: "Clubs", accelerator: "CmdOrCtrl+5", click: () => go("/clubs") },
        { label: "Communities", accelerator: "CmdOrCtrl+6", click: () => go("/communities") },
        { label: "Messages", accelerator: "CmdOrCtrl+7", click: () => go("/chats") },
        { label: "Notifications", accelerator: "CmdOrCtrl+8", click: () => go("/notifications") },
        { type: "separator" },
        { label: "Back", accelerator: isMac ? "Cmd+[" : "Alt+Left", click: () => main?.webContents.navigationHistory.canGoBack() && main.webContents.navigationHistory.goBack() },
        { label: "Forward", accelerator: isMac ? "Cmd+]" : "Alt+Right", click: () => main?.webContents.navigationHistory.canGoForward() && main.webContents.navigationHistory.goForward() },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Check for updates…", click: () => void checkForUpdatesNow() },
        { label: "Help and safety", click: () => go("/legal/guidelines") },
        { label: "Privacy policy", click: () => go("/legal/privacy") },
        { type: "separator" },
        { label: "Open TOGETHER in your browser", enabled: !!ORIGIN, click: () => openOutside(ORIGIN) },
        ...(isMac ? [] : [{ type: "separator" }, { label: "About TOGETHER", click: () => app.showAboutPanel() }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ─── start ────────────────────────────────────────────────────────────── */

app.setAboutPanelOptions({
  applicationName: "TOGETHER",
  applicationVersion: app.getVersion(),
  copyright: "TOGETHER",
  website: ORIGIN || undefined,
});

app.on("web-contents-created", (_e, contents) => guard(contents));

app.whenReady().then(() => {
  if (!primary) return;
  ipcMain.handle('together:connect', async (event, raw) => {
    if (!main || event.sender !== main.webContents || event.senderFrame !== main.webContents.mainFrame || event.senderFrame.url !== connectHref) return { error: 'Connection settings are only available from the local setup page.' };
    try {
      const address = validateOrigin(raw);
      for (const [route, valid] of [['/api/health', body => body.ok === true], ['/api/manifest', body => body.name === 'TOGETHER' && body.display === 'standalone']]) {
        const response = await net.fetch(address + route, { redirect: 'error', signal: AbortSignal.timeout(15000), credentials: 'omit' });
        if (!response.ok || !valid(await response.json())) throw new Error('That address did not respond as a TOGETHER server. Check the address and try again.');
      }
      const result = await dialog.showMessageBox(main, { type: 'question', buttons: ['Connect', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Connect to TOGETHER', message: `Connect to ${new URL(address).host}?`, detail: 'Sign in only if you trust this server. Your account information will be sent to this address.' });
      if (result.response !== 0) return { error: 'Connection cancelled.' };
      if (ORIGIN && ORIGIN !== address) { await main.webContents.session.clearStorageData(); await main.webContents.session.clearAuthCache(); }
      IN_APP_ORIGINS.delete(ORIGIN);
      appUrl = ORIGIN = address; IN_APP_ORIGINS.add(address);
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      fs.writeFileSync(path.join(app.getPath('userData'), 'connection.json'), JSON.stringify({ url: address }));
      buildMenu();
      await main.loadURL(address + '/home');
      return { ok: true };
    } catch (error) { return { error: error.message || 'Check your server address and internet connection.' }; }
  });
  buildMenu();
  createSplash();
  createMain();
  setupUpdates();
  setTimeout(() => void quietVersionCheck(), 15_000);
  app.on("activate", () => {
    if (!main) createMain();
  });
});

app.on("window-all-closed", () => {
  if (!isMac) app.quit();
});
