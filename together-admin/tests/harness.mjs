/**
 * Shared test harness for TOGETHER ADMIN.
 *  - a throwaway database (together_admin_test) on the embedded PostgreSQL,
 *    created fresh from all migrations; the real database is never touched;
 *  - one fake HTTP server standing in for Stripe, Render, GitHub and the main
 *    app's health endpoint, so no real provider is ever called;
 *  - the admin dev server, started with test-only secrets;
 *  - a small HTTP client with a cookie jar, Origin header and CSRF token.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl, dataDir } from "../../scripts/lib/env.mjs";
import { startEmbeddedPostgres, migrate } from "../../scripts/lib/database.mjs";
import { hashPassword } from "../src/server/crypto.ts";

export const ADMIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TEST_DB = "together_admin_test";
export const TEMP_PASSWORD = "666666";
export const STRONG_PASSWORD = "Cobalt-Harbor-7241-Quill";
export const STRIPE_KEY = "sk_test_admin_fake_key_0001";
export const RENDER_KEY = "rnd_test_admin_fake_key";
export const GITHUB_TOKEN = "ghp_test_admin_fake_token";
export const SHA_LIVE = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
export const SHA_OLD = "b2c3d4e5f60718293a4b5c6d7e8f901234567890";
export const SHA_BAD = "c3d4e5f60718293a4b5c6d7e8f90123456789012";
export const SHA_NEW = "d4e5f60718293a4b5c6d7e8f9012345678901234";

// ------------------------------------------------------------------ database
export async function setupDatabase() {
  if (!loadEnv()) throw new Error("Run START_TOGETHER.bat (or npm run together) once first, so 04_APP/.env.local exists.");
  if (process.env.DATABASE_MODE === "external") throw new Error("The admin tests only run against the local embedded database (DATABASE_MODE=external is set).");
  const db = await startEmbeddedPostgres(process.env);
  const root = postgres(adminDatabaseUrl(process.env, "postgres"), { max: 1, onnotice: () => {} });
  try {
    await root.unsafe(`drop database if exists "${TEST_DB}" with (force)`);
  } finally {
    await root.end();
  }
  await migrate({ ...process.env, DB_NAME: TEST_DB });
  const url = adminDatabaseUrl(process.env, TEST_DB);
  const sql = postgres(url, { max: 3, onnotice: () => {} });
  return { db, sql, url };
}

export async function dropDatabase() {
  const root = postgres(adminDatabaseUrl(process.env, "postgres"), { max: 1, onnotice: () => {} });
  try {
    await root.unsafe(`drop database if exists "${TEST_DB}" with (force)`);
  } finally {
    await root.end();
  }
}

/** Three members with profiles, plus webhook-style payment records. */
export async function seed(sql) {
  const users = {};
  for (const [nick, email, days] of [
    ["alice_test", "alice@example.test", 2],
    ["bob_test", "bob@example.test", 10],
    ["carol_test", "carol@example.test", 40],
  ]) {
    const [u] = await sql`
      insert into public.users (email, birth_date, terms_accepted_at, privacy_accepted_at, policy_version, created_at, last_active_at, stripe_customer_id)
      values (${email}, date '1995-05-05', now(), now(), 'test', now() - make_interval(days => ${days}), now() - make_interval(days => ${days}),
              ${nick === "alice_test" ? "cus_alice" : null})
      returning id`;
    await sql`insert into public.profiles (user_id, nickname, display_name) values (${u.id}, ${nick}, ${nick.replace("_test", "")})`;
    users[nick.replace("_test", "")] = u.id;
  }
  await sql`insert into public.payments (user_id, kind, plan, amount_cents, currency, status, description)
            values (${users.alice}, 'subscription', 'plus', 999, 'eur', 'paid', 'Plus monthly'),
                   (${users.bob}, 'subscription', 'plus', 999, 'eur', 'pending', 'Plus monthly')`;
  return users;
}

// ------------------------------------------------------------------ fake providers
const now = () => Math.floor(Date.now() / 1000);
const list = (url, data) => ({ object: "list", data, has_more: false, url });

export function createFakeState() {
  const t = now();
  return {
    requests: [],
    stripeDown: false,
    renderFailNext: false,
    stripe: {
      balance: { object: "balance", livemode: false, available: [{ amount: 1234, currency: "eur" }], pending: [{ amount: 4825, currency: "eur" }] },
      balanceTransactions: [
        { id: "txn_1", object: "balance_transaction", type: "charge", amount: 5000, fee: 175, net: 4825, currency: "eur", created: t - 3600 },
        { id: "txn_2", object: "balance_transaction", type: "refund", amount: -1000, fee: 0, net: -1000, currency: "eur", created: t - 1800 },
        { id: "txn_3", object: "balance_transaction", type: "payout", amount: -2000, fee: 0, net: -2000, currency: "eur", created: t - 900 },
      ],
      charges: [
        charge("ch_ok", "succeeded", 5000, t - 3600, { customer: { id: "cus_alice", object: "customer", email: "alice@example.test", name: "Alice" } }),
        charge("ch_pending", "pending", 3000, t - 3000),
        charge("ch_failed", "failed", 2000, t - 2400, { failure_message: "Your card was declined." }),
        charge("ch_uncaptured", "succeeded", 1500, t - 1200, { captured: false }),
      ],
      subscriptions: [
        {
          id: "sub_1", object: "subscription", status: "active", cancel_at_period_end: false, canceled_at: null, created: t - 86400 * 20, metadata: { plan: "plus" },
          customer: { id: "cus_alice", object: "customer", email: "alice@example.test" },
          items: { object: "list", data: [{ id: "si_1", current_period_end: t + 86400 * 10, price: { id: "price_plus", nickname: "Plus", unit_amount: 999, currency: "eur", recurring: { interval: "month" } } }] },
        },
      ],
      payouts: [{ id: "po_1", object: "payout", amount: 2000, currency: "eur", status: "paid", arrival_date: t - 86400, method: "standard", created: t - 86400 * 2 }],
    },
    render: {
      service: { id: "srv-test123", name: "together-web", branch: "main", autoDeploy: "yes", suspended: "not_suspended", serviceDetails: { url: "https://together.example.test" } },
      deploys: [
        { id: "dep-live0000000001", status: "live", trigger: "new_commit", commit: { id: SHA_LIVE, message: "Live build" }, createdAt: iso(-3600), finishedAt: iso(-3500) },
        { id: "dep-bad00000000001", status: "build_failed", trigger: "new_commit", commit: { id: SHA_BAD, message: "Broken build" }, createdAt: iso(-7200), finishedAt: iso(-7100) },
        { id: "dep-old00000000001", status: "deactivated", trigger: "new_commit", commit: { id: SHA_OLD, message: "Older build" }, createdAt: iso(-86400), finishedAt: iso(-86300) },
      ],
    },
    github: {
      commits: [SHA_NEW, SHA_LIVE, SHA_OLD, SHA_BAD],
    },
  };
}

function charge(id, status, amount, created, extra = {}) {
  return {
    id, object: "charge", status, amount, amount_refunded: 0, refunded: false, captured: status === "succeeded", currency: "eur", created,
    customer: null, payment_intent: null, description: "Plus monthly", billing_details: { name: null, email: null }, receipt_email: null,
    failure_message: null, metadata: {}, ...extra,
  };
}

function iso(offsetSec) {
  return new Date(Date.now() + offsetSec * 1000).toISOString();
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

export function startFakeProviders(state) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://fake");
      const p = url.pathname;
      const method = req.method;
      const auth = req.headers.authorization || "";
      const provider = p.startsWith("/v1/") ? "stripe" : p.startsWith("/render/") ? "render" : p.startsWith("/github/") ? "github" : "app";
      state.requests.push({ provider, method, path: p, query: url.search, body: raw });

      if (provider === "app") return p === "/app/api/health" ? send(res, 200, { status: "ok" }) : send(res, 404, { error: "not found" });

      if (provider === "stripe") {
        if (auth !== `Bearer ${STRIPE_KEY}`) return send(res, 401, { error: { type: "invalid_request_error", message: "Invalid API Key provided." } });
        if (state.stripeDown) return send(res, 500, { error: { type: "api_error", message: "Fake Stripe is down." } });
        if (method !== "GET") return send(res, 400, { error: { type: "invalid_request_error", message: "The admin must only read from Stripe." } });
        const s = state.stripe;
        if (p === "/v1/balance") return send(res, 200, s.balance);
        if (p === "/v1/balance_transactions") return send(res, 200, list(p, s.balanceTransactions));
        if (p === "/v1/charges") {
          const status = url.searchParams.get("status");
          return send(res, 200, list(p, status ? s.charges.filter((c) => c.status === status) : s.charges));
        }
        if (p === "/v1/subscriptions") return send(res, 200, list(p, s.subscriptions));
        if (p === "/v1/payouts") return send(res, 200, list(p, s.payouts));
        return send(res, 200, list(p, []));
      }

      if (provider === "render") {
        if (auth !== `Bearer ${RENDER_KEY}`) return send(res, 401, { message: "unauthorized" });
        const r = state.render;
        const base = `/render/v1/services/${r.service.id}`;
        if (method === "GET" && p === base) return send(res, 200, r.service);
        if (method === "GET" && p === `${base}/deploys`) return send(res, 200, r.deploys.map((d) => ({ deploy: d, cursor: d.id })));
        if (method === "POST" && (p === `${base}/deploys` || p === `${base}/rollback`)) {
          if (state.renderFailNext) {
            state.renderFailNext = false;
            return send(res, 500, { message: "Fake Render failure" });
          }
          const body = JSON.parse(raw || "{}");
          const rollback = p.endsWith("/rollback");
          const source = rollback ? r.deploys.find((d) => d.id === body.deployId) : null;
          const d = {
            id: `dep-new${crypto.randomBytes(6).toString("hex")}`,
            status: "created",
            trigger: rollback ? "rollback" : "api",
            commit: { id: rollback ? source?.commit.id : body.commitId || SHA_LIVE, message: rollback ? "Rollback" : "Requested from admin" },
            createdAt: iso(0),
            finishedAt: null,
          };
          r.deploys.unshift(d);
          return send(res, 201, d);
        }
        return send(res, 404, { message: "not found" });
      }

      // github
      const repo = "/github/repos/acme/together";
      if (method !== "GET") return send(res, 405, { message: "read only" });
      if (p === `${repo}/actions/runs`) {
        return send(res, 200, {
          workflow_runs: [
            { id: 11, name: "CI", display_title: "Broken build", head_branch: "main", head_sha: SHA_BAD, status: "completed", conclusion: "failure", html_url: "https://github.example.test/runs/11", created_at: iso(-7200), updated_at: iso(-7100), event: "push" },
            { id: 10, name: "CI", display_title: "Live build", head_branch: "main", head_sha: SHA_LIVE, status: "completed", conclusion: "success", html_url: "https://github.example.test/runs/10", created_at: iso(-3600), updated_at: iso(-3500), event: "push" },
          ],
        });
      }
      if (p === `${repo}/actions/runs/11/jobs`) {
        return send(res, 200, { jobs: [{ name: "test", conclusion: "failure", html_url: "https://github.example.test/jobs/1", steps: [{ name: "npm test", conclusion: "failure" }] }] });
      }
      if (p === `${repo}/commits`) {
        return send(res, 200, state.github.commits.map((sha, i) => ({ sha, html_url: `https://github.example.test/commit/${sha}`, commit: { message: `Commit ${i}`, author: { name: "Dev", date: iso(-i * 3600) } } })));
      }
      const m = p.match(/^\/github\/repos\/acme\/together\/commits\/([0-9a-f]{7,40})$/);
      if (m) {
        const sha = state.github.commits.find((c) => c.startsWith(m[1]));
        return sha ? send(res, 200, { sha }) : send(res, 404, { message: "No commit found for SHA" });
      }
      return send(res, 404, { message: "Not Found" });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

// ------------------------------------------------------------------ admin server
export function testKeys() {
  return { session: crypto.randomBytes(32).toString("hex"), encryption: crypto.randomBytes(32).toString("hex") };
}

export async function adminEnv({ port, dbUrl, fakeBase, keys, overrides = {} }) {
  const env = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    ADMIN_URL: `http://127.0.0.1:${port}`,
    ADMIN_SESSION_SECRET: keys.session,
    ADMIN_ENCRYPTION_KEY: keys.encryption,
    // Next's dotenv expansion also processes inherited values when the same key
    // exists in .env.local. Preserve the separators of this test-only hash.
    ADMIN_OWNER_PASSWORD_HASH: (await hashPassword(TEMP_PASSWORD)).replaceAll("$", "\\$"),
    ADMIN_DATABASE_URL: dbUrl,
    ADMIN_ALLOWED_IPS: "",
    CLIENT_IP_HEADER: "",
    TRUSTED_PROXY_HOPS: "1",
    ADMIN_IDLE_MINUTES: "30",
    // The suite makes far more requests per minute than a person would.
    ADMIN_RATE_LIMIT_PER_MINUTE: "5000",
    ADMIN_SESSION_HOURS: "8",
    ADMIN_ENFORCE_PRODUCTION_RULES: "false",
    ADMIN_STRIPE_SECRET_KEY: STRIPE_KEY,
    STRIPE_SECRET_KEY: STRIPE_KEY,
    ADMIN_STRIPE_API_BASE: fakeBase,
    RENDER_API_KEY: RENDER_KEY,
    RENDER_SERVICE_ID: "srv-test123",
    ADMIN_RENDER_API_BASE: `${fakeBase}/render/v1`,
    GITHUB_REPOSITORY: "acme/together",
    GITHUB_TOKEN: GITHUB_TOKEN,
    ADMIN_GITHUB_API_BASE: `${fakeBase}/github`,
    ADMIN_MAIN_APP_URL: `${fakeBase}/app`,
    TOGETHER_BUILD: "test-build",
    ...overrides,
  };
  delete env.NODE_ENV;
  return env;
}

export async function startAdmin({ port, env, logName = "admin-test-server.log" }) {
  const nextBin = path.resolve(ADMIN_DIR, "..", "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "dev", "-H", "127.0.0.1", "-p", String(port)], { cwd: ADMIN_DIR, env, stdio: ["ignore", "pipe", "pipe"] });
  const logDir = path.join(dataDir(process.env), "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const log = fs.createWriteStream(path.join(logDir, logName));
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  let output = "";
  let exited = false;
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  child.on("exit", () => (exited = true));
  const base = `http://127.0.0.1:${port}`;
  const start = Date.now();
  while (Date.now() - start < 180_000) {
    if (output.includes("Another next dev server is already running")) {
      await stopAdmin(child);
      throw new Error("Another admin dev server is running in together-admin. Stop it first (npm run admin:dev).");
    }
    if (exited) throw new Error(`The admin test server exited early; see data/logs/${logName}.`);
    try {
      const r = await fetch(`${base}/login`, { headers: { "x-forwarded-for": "192.0.2.1" } });
      if (r.status === 200) return child;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await stopAdmin(child);
  throw new Error("The admin test server did not start within 3 minutes.");
}

export async function stopAdmin(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 800));
}

// ------------------------------------------------------------------ client
export class Client {
  constructor(base, { ip = "198.51.100.10", origin = base, ua = "together-admin-tests/1.0" } = {}) {
    this.base = base;
    this.ip = ip;
    this.origin = origin;
    this.ua = ua;
    this.cookies = new Map();
    this.csrf = null;
    this.lastSetCookies = [];
  }

  async request(method, pathname, { body, headers = {}, csrf = true } = {}) {
    const h = { "user-agent": this.ua, "x-forwarded-for": this.ip, ...headers };
    if (this.origin) h.origin = this.origin;
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (cookie) h.cookie = cookie;
    if (body !== undefined) h["content-type"] = "application/json";
    if (csrf && this.csrf && method !== "GET" && !("x-csrf-token" in headers)) h["x-csrf-token"] = this.csrf;
    const res = await fetch(this.base + pathname, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.lastSetCookies = res.headers.getSetCookie();
    for (const c of this.lastSetCookies) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (!v || /max-age=0/i.test(c)) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, data, text, headers: res.headers, setCookies: this.lastSetCookies };
  }

  get(p, o) {
    return this.request("GET", p, o);
  }
  post(p, body, o = {}) {
    return this.request("POST", p, { ...o, body });
  }
  patch(p, body, o = {}) {
    return this.request("PATCH", p, { ...o, body });
  }

  async login(password = TEMP_PASSWORD) {
    const r = await this.post("/api/auth/login", { password });
    if (r.status === 200 && r.data.next === "done") await this.refreshCsrf();
    return r;
  }

  async refreshCsrf() {
    const r = await this.get("/api/auth/session");
    this.csrf = r.status === 200 ? r.data.csrf : null;
    return r;
  }

  sessionToken() {
    return this.cookies.get("__Host-tga_session") ?? this.cookies.get("tga_session") ?? null;
  }
}

export const sessionIdOf = (token) => crypto.createHash("sha256").update(token).digest("hex");
