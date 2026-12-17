#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// TOGETHER launcher — used by START_TOGETHER.bat (and `npm run together`).
//
//   1. checks Node.js and installs dependencies when needed
//   2. checks (and on first run creates) the environment configuration
//   3. starts the database (bundled PostgreSQL 18, or checks an external one)
//   4. applies database migrations
//   5. checks the app's own database connection and Row Level Security
//   6. builds the app when the code changed (production mode)
//   7. starts the backend + web server, waits until healthy, opens the browser
//
// Flags: --dev (hot-reload dev server), --no-browser, --check (stop after step 5)
// ─────────────────────────────────────────────────────────────────────────────
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { APP_DIR, ROOT_DIR, ENV_FILE, ENV_EXAMPLE, readEnvFile, setEnvValues, secret, hexSecret, dataDir, log, color } from "./lib/env.mjs";

const args = new Set(process.argv.slice(2));
const DEV = args.has("--dev");
const OPEN_BROWSER = !args.has("--no-browser");
const CHECK_ONLY = args.has("--check");
const TOTAL = CHECK_ONLY ? 5 : 7;
const isWin = process.platform === "win32";

let database = null;
let server = null;
let shuttingDown = false;

function banner() {
  console.log("");
  console.log(color.bold("  ◯•  TOGETHER"));
  console.log(color.dim(`      ${DEV ? "development" : "production"} launcher · ${new Date().toLocaleString()}`));
  console.log("");
}

function fail(message, hint) {
  log.fail(message, hint);
  shutdown(1);
}

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (server && !server.killed) {
    console.log(color.dim("\n  Stopping the app server…"));
    if (isWin) spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], { stdio: "ignore" });
    else server.kill("SIGTERM");
  }
  if (database && !database.reused) {
    console.log(color.dim("  Stopping the database…"));
    await database.stop().catch(() => {});
  }
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("uncaughtException", (e) => fail("Unexpected error: " + (e?.message ?? e), e?.hint));
process.on("unhandledRejection", (e) => fail("Unexpected error: " + (e?.message ?? e), e?.hint));

function hashFiles(paths) {
  const h = crypto.createHash("sha256");
  const walk = (p) => {
    if (!fs.existsSync(p)) return;
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p).sort()) walk(path.join(p, name));
    } else {
      h.update(path.relative(APP_DIR, p));
      h.update(fs.readFileSync(p));
    }
  };
  paths.forEach((p) => walk(path.join(APP_DIR, p)));
  return h.digest("hex");
}

function run(cmd, cmdArgs, opts = {}) {
  // npm is a .cmd script on Windows, which needs a shell: pass one command line.
  if (opts.shell === false) return spawnSync(cmd, cmdArgs, { cwd: APP_DIR, stdio: "inherit", ...opts });
  return spawnSync([cmd, ...cmdArgs].join(" "), { cwd: APP_DIR, stdio: "inherit", shell: true, ...opts });
}

// ── 1 · Node.js and dependencies ────────────────────────────────────────────
// Is something listening on this local port (the bundled database or a TOGETHER server)?
function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (open) => { socket.destroy(); resolve(open); };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}

async function stepDependencies() {
  log.step(1, TOTAL, "Checking Node.js and dependencies");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 20 || (major === 20 && minor < 9)) {
    fail(`Node.js ${process.versions.node} is too old.`, "Install Node.js 20.9 or newer (LTS) from https://nodejs.org and run START_TOGETHER.bat again.");
  }
  log.ok(`Node.js ${process.versions.node}`);

  const lock = path.join(APP_DIR, "package-lock.json");
  const stampFile = path.join(APP_DIR, "node_modules", ".together-deps");
  const want = crypto.createHash("sha256").update(fs.readFileSync(lock)).digest("hex");
  const have = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, "utf8") : "";
  const required = ["next", "react", "postgres", "embedded-postgres", "sharp", "stripe", "zod", "swr"];
  const missing = required.filter((m) => !fs.existsSync(path.join(APP_DIR, "node_modules", m, "package.json")));
  if (want !== have || missing.length) {
    log.info(missing.length ? `Installing dependencies (missing: ${missing.join(", ")})…` : "Updating dependencies…");
    // npm ci deletes node_modules first. On Windows the files of a running database or server are locked,
    // so the delete stops half-way and leaves node_modules broken. Never reinstall under a running TOGETHER.
    const cfg = fs.existsSync(ENV_FILE) ? readEnvFile() : {};
    const busy = [];
    if (await portOpen(Number(cfg.DB_PORT || 54329))) busy.push(`the database (port ${cfg.DB_PORT || 54329})`);
    if (await portOpen(Number(cfg.PORT || 3000))) busy.push(`the app (port ${cfg.PORT || 3000})`);
    if (busy.length) {
      return fail(`TOGETHER is still running (${busy.join(" and ")}), so its dependencies can't be updated now.`, "Close the other TOGETHER window (or stop the running database), then run START_TOGETHER.bat again.");
    }
    // Only one window installs at a time: a second launcher would delete the files the first is writing.
    const lockFile = path.join(APP_DIR, ".deps-install.lock");
    let fd;
    try {
      fd = fs.openSync(lockFile, "wx");
    } catch {
      const pid = Number(fs.readFileSync(lockFile, "utf8"));
      let alive = false;
      try { if (pid) { process.kill(pid, 0); alive = true; } } catch { /* stale lock */ }
      if (alive) return fail("Another TOGETHER window is installing dependencies.", "Wait for that window to finish and use it, then close this one.");
      fs.rmSync(lockFile, { force: true });
      fd = fs.openSync(lockFile, "wx");
    }
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
    const res = run("npm", ["ci", "--no-audit", "--no-fund", "--loglevel=error"]);
    fs.rmSync(lockFile, { force: true });
    if (res.status !== 0) {
      return fail("Installing dependencies failed.", "Check your internet connection and run START_TOGETHER.bat again.\nIf it keeps failing, delete 04_APP/node_modules and try again.");
    }
    fs.writeFileSync(stampFile, want);
  }
  log.ok("Dependencies installed");
}

// ── 2 · Environment ─────────────────────────────────────────────────────────
function stepEnvironment() {
  log.step(2, TOTAL, "Checking the configuration (04_APP/.env.local)");
  if (!fs.existsSync(ENV_FILE)) {
    fs.copyFileSync(ENV_EXAMPLE, ENV_FILE);
    log.ok("Created .env.local from .env.example");
  }
  let env = readEnvFile();
  const generated = {};
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) generated.SESSION_SECRET = secret(48);
  const docKey = (env.DOCUMENT_ENCRYPTION_KEY || "").trim();
  const docKeyOk = /^[0-9a-f]{64}$/i.test(docKey) || (/^[A-Za-z0-9+/_-]{43}=?$/.test(docKey) && Buffer.from(docKey, "base64").length === 32);
  if (!docKeyOk) {
    if (docKey) {
      fail("DOCUMENT_ENCRYPTION_KEY is invalid.", "It must be 64 hexadecimal characters (or 32 bytes in base64). Do not replace an existing key: stored documents need it.");
    }
    generated.DOCUMENT_ENCRYPTION_KEY = hexSecret(32);
  }
  if ((env.DATABASE_MODE || "embedded") === "embedded") {
    if (!env.DB_SUPERUSER_PASSWORD) generated.DB_SUPERUSER_PASSWORD = secret(24);
    if (!env.DB_APP_PASSWORD) generated.DB_APP_PASSWORD = secret(24);
    const port = env.DB_PORT || "54329";
    const name = env.DB_NAME || "together";
    const appPw = generated.DB_APP_PASSWORD || env.DB_APP_PASSWORD;
    const url = `postgres://together_app:${encodeURIComponent(appPw)}@127.0.0.1:${port}/${name}`;
    if (env.DATABASE_URL !== url) generated.DATABASE_URL = url;
  }
  if (Object.keys(generated).length) {
    setEnvValues(generated);
    log.ok(`Generated ${Object.keys(generated).filter((k) => k !== "DATABASE_URL").join(", ") || "database URL"}`);
    env = readEnvFile();
  }

  const problems = [];
  try {
    const u = new URL(env.APP_URL);
    if (!/^https?:$/.test(u.protocol)) problems.push("APP_URL must start with http:// or https://");
  } catch {
    problems.push("APP_URL is not a valid URL (example: http://localhost:3000)");
  }
  if (!/^\d+$/.test(env.PORT || "3000")) problems.push("PORT must be a number");
  if (env.DATABASE_MODE === "external") {
    if (!env.DATABASE_ADMIN_URL) problems.push("DATABASE_ADMIN_URL is required for DATABASE_MODE=external");
    if (!env.DB_APP_PASSWORD || env.DB_APP_PASSWORD.length < 16) problems.push("DB_APP_PASSWORD (16+ characters) is required for DATABASE_MODE=external");
  } else if (env.DATABASE_MODE && env.DATABASE_MODE !== "embedded") {
    problems.push("DATABASE_MODE must be embedded or external");
  }
  if (problems.length) fail("The configuration has problems:", problems.map((p) => "• " + p).join("\n") + "\nEdit 04_APP/.env.local and start again.");

  for (const [k, v] of Object.entries(env)) if (process.env[k] === undefined || process.env[k] === "") process.env[k] = v;
  log.ok(`App URL ${env.APP_URL}`);

  // FREE works without Stripe. A paid plan is sold only with the key, webhook secret, its Product id and a Price id.
  const onSale = [
    env.STRIPE_PRODUCT_PREMIUM && (env.STRIPE_PRICE_PREMIUM_MONTHLY || env.STRIPE_PRICE_PREMIUM_YEARLY) ? "TOGETHER PREMIUM" : null,
    env.STRIPE_PRODUCT_CLUB && (env.STRIPE_PRICE_CLUB_MONTHLY || env.STRIPE_PRICE_CLUB_YEARLY || env.STRIPE_PRICE_CLUB) ? "TOGETHER CLUB" : null,
  ].filter(Boolean);
  if (env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && onSale.length) {
    log.ok(`Stripe ${env.STRIPE_SECRET_KEY.startsWith("sk_live") ? color.yellow("LIVE mode") : "test mode"}: ${onSale.join(" and ")} on sale`);
  } else if (env.STRIPE_SECRET_KEY) {
    log.warn("Stripe is only partly configured: paid plans need STRIPE_WEBHOOK_SECRET, STRIPE_PRODUCT_* and STRIPE_PRICE_*_MONTHLY (npm run stripe:setup). FREE works.");
  } else {
    log.ok("Payments off: everyone is on FREE until Stripe is configured (docs/PREMIUM_AND_LAUNCH_REPORT.md).");
  }
  if (env.SMTP_HOST) log.ok(`E-mail via ${env.SMTP_HOST}`);
  else if (env.GMAIL_USER && env.GMAIL_APP_PASSWORD) log.ok("E-mail via Gmail (smtp.gmail.com:465). Test it with: npm run mail:test -- you@example.com");
  else log.warn("E-mail is not configured: nothing is sent, e-mails are saved to data/outbox. Set GMAIL_USER and GMAIL_APP_PASSWORD in 04_APP/.env.local (README → E-mail with Gmail).");
  if (!env.OPERATOR_NAME || !env.OPERATOR_ADDRESS || !env.OPERATOR_EMAIL) {
    log.warn("Operator details (OPERATOR_*) are empty: fill them in before going public (Impressum, privacy policy).");
  }
  return env;
}

// ── 3 · Database server ─────────────────────────────────────────────────────
async function stepDatabase(env) {
  log.step(3, TOTAL, "Starting the database");
  const { startEmbeddedPostgres } = await import("./lib/database.mjs");
  if (env.DATABASE_MODE === "external") {
    log.ok("Using an external PostgreSQL server (DATABASE_MODE=external)");
    return;
  }
  const logFile = path.join(dataDir(env), "logs", "postgres.log");
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const out = fs.createWriteStream(logFile, { flags: "a" });
  try {
    database = await startEmbeddedPostgres(env, { onLog: (m) => out.write(m.endsWith("\n") ? m : m + "\n") });
  } catch (e) {
    fail("The database could not start: " + e.message, e.hint ?? `Details are in ${logFile}.\nIf you run this window as Administrator, start it normally instead (PostgreSQL refuses to run with admin rights).`);
  }
  log.ok(database.reused ? `PostgreSQL already running on port ${env.DB_PORT}` : `PostgreSQL 18 running on 127.0.0.1:${env.DB_PORT}${database.fresh ? " (new database created)" : ""}`);
  log.info(`Data folder: ${path.join(dataDir(env), "postgres")}`);
}

// ── 4 · Migrations ──────────────────────────────────────────────────────────
async function stepMigrations(env) {
  log.step(4, TOTAL, "Applying database migrations");
  const { migrate } = await import("./lib/database.mjs");
  try {
    const applied = await migrate(env, { log: (m) => log.info(m) });
    log.ok(applied.length ? `${applied.length} migration(s) applied` : "Database schema is up to date");
  } catch (e) {
    fail("Database migration failed: " + e.message, env.DATABASE_MODE === "external"
      ? "Check DATABASE_ADMIN_URL in 04_APP/.env.local (user, password, host, database)."
      : "Check data/logs/postgres.log. Your data was not changed: each migration runs in a transaction.");
  }
}

// ── 5 · App connection ──────────────────────────────────────────────────────
async function stepConnection(env) {
  log.step(5, TOTAL, "Checking the app's database connection");
  const { checkAppConnection } = await import("./lib/database.mjs");
  try {
    const info = await checkAppConnection(env);
    log.ok(`Connected as ${info.role} · ${info.version.split(" ").slice(0, 2).join(" ")}`);
    log.ok(`Row Level Security active on ${info.rls_tables} tables · ${info.interests} interests loaded`);
  } catch (e) {
    fail("The app cannot connect to the database: " + e.message, "Check DATABASE_URL and DB_APP_PASSWORD in 04_APP/.env.local.");
  }
}

// ── 6 · Build ───────────────────────────────────────────────────────────────
function stepBuild(env) {
  log.step(6, TOTAL, DEV ? "Preparing the development server" : "Building the app");
  if (DEV) {
    log.ok("Development mode: pages compile on first visit");
    return;
  }
  const publicEnv = Object.entries(env).filter(([k]) => k.startsWith("NEXT_PUBLIC_")).map(([k, v]) => `${k}=${v}`).join("\n");
  const stamp = hashFiles(["src", "public", "next.config.ts", "package-lock.json", "postcss.config.mjs", "tsconfig.json"]) + crypto.createHash("sha256").update(publicEnv).digest("hex");
  const stampFile = path.join(APP_DIR, ".next", "together-build-stamp");
  if (fs.existsSync(stampFile) && fs.readFileSync(stampFile, "utf8") === stamp && fs.existsSync(path.join(APP_DIR, ".next", "BUILD_ID"))) {
    log.ok("Build is up to date");
    return;
  }
  log.info("Compiling (first run or code changed). This takes 1–3 minutes…");
  const res = run(process.execPath, [path.join("node_modules", "next", "dist", "bin", "next"), "build"], { shell: false, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });
  if (res.status !== 0) fail("The build failed.", "See the error above.");
  fs.writeFileSync(stampFile, stamp);
  log.ok("Build complete");
}

// ── 7 · Server ──────────────────────────────────────────────────────────────
async function stepServer(env) {
  const port = Number(env.PORT || 3000);
  log.step(7, TOTAL, `Starting TOGETHER (backend API + web app) on port ${port}`);
  const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
  const cmd = DEV ? ["dev", "-p", String(port)] : ["start", "-p", String(port)];
  server = spawn(process.execPath, [nextBin, ...cmd], {
    cwd: APP_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: DEV ? "development" : "production" },
  });
  const logFile = fs.createWriteStream(path.join(dataDir(env), "logs", "app.log"), { flags: "a" });
  const relay = (chunk) => {
    const text = chunk.toString();
    logFile.write(text);
    for (const line of text.split(/\r?\n/)) {
      if (/\[mail\]|error|Error|warn/i.test(line) && line.trim()) console.log("      " + color.dim("app │ ") + line);
    }
  };
  server.stdout.on("data", relay);
  server.stderr.on("data", relay);
  server.on("exit", (code) => {
    if (!shuttingDown) fail(`The app server stopped (exit code ${code}).`, `See ${path.join(dataDir(env), "logs", "app.log")}`);
  });

  const url = `http://localhost:${port}`;
  const started = Date.now();
  while (Date.now() - started < 180000) {
    try {
      const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) break;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 800));
  }
  try {
    const res = await fetch(`${url}/api/health`);
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body?.error || res.statusText);
  } catch (e) {
    fail("The app did not become healthy: " + e.message, `See ${path.join(dataDir(env), "logs", "app.log")}`);
  }
  log.ok("Backend API healthy (database reachable)");
  log.ok("Web app ready");

  console.log("");
  console.log(`  ${color.green("●")} ${color.bold("TOGETHER is running:")} ${color.cyan(env.APP_URL || url)}`);
  console.log(color.dim("    Keep this window open while you use the app. Press Ctrl+C to stop."));
  console.log(color.dim("    First account? Make it an admin with: npm --prefix 04_APP run make-admin -- you@example.com"));
  console.log("");
  if (OPEN_BROWSER) {
    if (isWin) spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
    else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { stdio: "ignore", detached: true }).unref();
  }
}

banner();
await stepDependencies();
const env = stepEnvironment();
await stepDatabase(env);
await stepMigrations(env);
await stepConnection(env);
if (CHECK_ONLY) {
  console.log(color.green("\n  All checks passed."));
  await shutdown(0);
} else {
  stepBuild(env);
  await stepServer(env);
}
void ROOT_DIR;
