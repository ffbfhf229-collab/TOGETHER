#!/usr/bin/env node
/**
 * Ten-user end-to-end test: ten separate members use TOGETHER at the same time and
 * actually do things: sign up, onboard, search and filter for each other, send,
 * accept, decline and race friend requests, get matched live on Planet, chat in
 * several conversations at once, react to posts, block, log out and back in.
 *
 * Every member keeps its own live connection (/api/realtime, Server-Sent Events)
 * open like the app does, so "arrives without refreshing" is measured, not assumed:
 * a step only passes when the event really reached the other member's stream.
 *
 *   node tests/ten-user-e2e.mjs --local
 *       runs the existing production build (`npm run build`) with `next start` on
 *       127.0.0.1:3197 against its own throw-away embedded database (together_ten),
 *       checks the database rows directly, restarts the server half-way to prove
 *       sessions, data and live delivery recover, and deletes everything at the end.
 *
 *   node tests/ten-user-e2e.mjs --base https://<service>.onrender.com
 *       runs against a deployed server. Production allows 5 sign-ups and 5 account
 *       deletions per IP and hour, so ten accounts need two hours from one connection
 *       (or two connections); the script stops before signing up if that is not
 *       allowed (--i-know-the-limits skips that check).
 *
 * Accounts are throw-away (ten-…@e2e.together.test). The report (every step, every
 * request with status and time, live-delivery latencies) is written to
 * data/logs/ten-user-e2e-<time>.json.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const LOCAL = argv.includes("--local");
const LOCAL_PORT = 3197;
const DB_NAME = "together_ten";
let BASE = (LOCAL ? `http://127.0.0.1:${LOCAL_PORT}` : (arg("--base") ?? process.env.BASE_URL ?? "")).replace(/\/$/, "");
if (!BASE) {
  console.error("Give --local, or --base <public URL>.");
  process.exit(2);
}
if (!LOCAL && !argv.includes("--i-know-the-limits")) {
  console.error("A deployed server allows 5 sign-ups per IP and hour; this test needs 10. Run it with --local, or add --i-know-the-limits.");
  process.exit(2);
}
const N = 10;
const LIVE_MS = 10_000; // a live event must arrive within this
const run = crypto.randomBytes(3).toString("hex");

// ---------------------------------------------------------------- report
const report = { base: BASE, mode: LOCAL ? "local production build" : "remote", started: new Date().toISOString(), users: N, workflows: [], requests: [], live: [], notes: [] };
const results = { pass: 0, fail: 0 };
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.pass++;
    report.workflows.push({ name, ok: true, ms: Date.now() - t0, ...(detail ? { detail } : {}) });
    console.log(`  \x1b[32m✓\x1b[0m ${name}${detail ? `  (${detail})` : ""}`);
    return true;
  } catch (e) {
    results.fail++;
    report.workflows.push({ name, ok: false, ms: Date.now() - t0, error: e.message });
    console.log(`  \x1b[31m✗ ${name}\x1b[0m\n      ${e.message}`);
    return false;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function expect(res, status, what = "") {
  if (res.status !== status) throw new Error(`${what} expected HTTP ${status}, got ${res.status}: ${JSON.stringify(res.body).slice(0, 240)}`);
  return res;
}
const all = (fn) => Promise.all(users.map((u, i) => fn(u, i)));
const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const labels = (ids) => ids.map((id) => users.find((u) => u.id === id)?.label ?? "other").sort().join(",");
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };

// ---------------------------------------------------------------- client
class Member {
  constructor(i) {
    this.i = i;
    this.label = `u${i + 1}`;
    this.cookies = new Map();
    this.ip = `10.78.${crypto.randomInt(1, 250)}.${i + 1}`;
    this.nickname = `ten_${run}_${i + 1}`;
    this.email = `ten-${run}-${i + 1}@e2e.together.test`;
    this.password = `Ten-${crypto.randomBytes(9).toString("base64url")}9a`;
    this.seen = [];
    this.streams = [];
    this.chats = {}; // other member label → conversation id
  }
  headers(extra = {}) {
    const h = { Origin: BASE, ...(LOCAL ? { "X-Forwarded-For": this.ip } : {}), ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return h;
  }
  async req(method, url, body) {
    const headers = this.headers();
    let payload;
    if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    const t0 = performance.now();
    let res;
    try {
      res = await fetch(BASE + url, { method, headers, body: payload, redirect: "manual", signal: AbortSignal.timeout(60_000) });
    } catch (e) {
      report.requests.push({ user: this.label, method, path: template(url), status: 0, ms: Math.round(performance.now() - t0), error: e.message });
      throw new Error(`${this.label} ${method} ${url}: ${e.message}`);
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [k, ...v] = pair.split("=");
      const value = v.join("=");
      if (value) this.cookies.set(k.trim(), value); else this.cookies.delete(k.trim());
    }
    const text = await res.text();
    const ms = Math.round(performance.now() - t0);
    report.requests.push({ user: this.label, method, path: template(url), status: res.status, ms });
    this.seen.push(text);
    let out = text;
    if ((res.headers.get("content-type") ?? "").includes("json")) { try { out = JSON.parse(text); } catch { out = text; } }
    return { status: res.status, body: out, ms };
  }
  get(u) { return this.req("GET", u); }
  post(u, b = {}) { return this.req("POST", u, b); }
  patch(u, b) { return this.req("PATCH", u, b); }
  /** Opens a live stream like the app does (personal, or ?conversation=<id>). */
  async stream(query = "") {
    const s = new LiveStream(this, query);
    await s.open();
    this.streams.push(s);
    return s;
  }
  closeStreams() { for (const s of this.streams) s.close(); this.streams = []; }
}
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const template = (url) => url.split("?")[0].replace(UUID, ":id");

/** Minimal Server-Sent-Events reader over fetch: records every event with its arrival time. */
class LiveStream {
  constructor(member, query) { this.m = member; this.query = query; this.events = []; this.waiters = []; this.status = 0; this.closed = false; }
  async open() {
    this.ac = new AbortController();
    const res = await fetch(`${BASE}/api/realtime${this.query ? `?${this.query}` : ""}`, { headers: this.m.headers({ Accept: "text/event-stream" }), signal: this.ac.signal });
    this.status = res.status;
    if (res.status !== 200) { await res.text().catch(() => {}); return this; }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    this.done = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let k;
          while ((k = buf.indexOf("\n\n")) >= 0) {
            const chunk = buf.slice(0, k);
            buf = buf.slice(k + 2);
            let type = "message", data = "";
            for (const line of chunk.split("\n")) {
              if (line.startsWith("event: ")) type = line.slice(7);
              else if (line.startsWith("data: ")) data += line.slice(6);
            }
            if (!data) continue;
            let parsed = {};
            try { parsed = JSON.parse(data); } catch { /* ignore */ }
            this.m.seen.push(data);
            const ev = { type, data: parsed, at: performance.now() };
            this.events.push(ev);
            this.waiters = this.waiters.filter((w) => !(w.pred(ev) && (w.resolve(ev), true)));
          }
        }
      } catch { /* aborted */ }
      this.closed = true;
    })();
    await this.waitFor((e) => e.type === "ready", LIVE_MS, "ready");
    return this;
  }
  /** Resolves with the first matching event (already received or still to come). */
  waitFor(pred, ms = LIVE_MS, what = "event") {
    const hit = this.events.find(pred);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve: (e) => { clearTimeout(t); resolve(e); } };
      const t = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); reject(new Error(`${this.m.label}: no live "${what}" within ${ms} ms`)); }, ms);
      this.waiters.push(w);
    });
  }
  close() { this.closed = true; this.ac?.abort(); }
}
/** Waits for a live event and records how long it took from `since` (performance.now()). */
async function live(stream, pred, what, since) {
  const ev = await stream.waitFor((e) => e.at >= since && pred(e), LIVE_MS, what);
  const ms = Math.round(ev.at - since);
  report.live.push({ user: stream.m.label, what, ms });
  return ms;
}

// ---------------------------------------------------------------- local server
let server = null;
let db = null;
let localEnv = null;
async function startLocal() {
  const { loadEnv, APP_DIR, dataDir, adminDatabaseUrl } = await import("../scripts/lib/env.mjs");
  const { startEmbeddedPostgres, migrate } = await import("../scripts/lib/database.mjs");
  if (!loadEnv()) throw new Error("04_APP/.env.local is missing: run npm run together once first.");
  if (process.env.DATABASE_MODE === "external") throw new Error("--local needs the embedded database.");
  if (!fs.existsSync(path.join(APP_DIR, ".next", "BUILD_ID"))) throw new Error("No production build: run npm run build first.");
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${DB_NAME}`;
  Object.assign(process.env, { DB_NAME, DATABASE_URL: url.href, STORAGE_DRIVER: "local", CLOUDINARY_URL: "", CLOUDINARY_CLOUD_NAME: "" });
  db = await startEmbeddedPostgres(process.env);
  const { default: postgres } = await import("postgres");
  const admin = postgres(adminDatabaseUrl(process.env, "postgres"), { max: 1, onnotice: () => {} });
  try { await admin.unsafe(`drop database if exists ${DB_NAME} with (force)`); } finally { await admin.end(); }
  await migrate(process.env, { log: () => {} });
  localEnv = { APP_DIR, logDir: path.join(dataDir(process.env), "logs") };
  fs.mkdirSync(localEnv.logDir, { recursive: true });
  await startNext();
}
async function startNext() {
  const log = fs.createWriteStream(path.join(localEnv.logDir, "ten-user-e2e-server.log"), { flags: "a" });
  const nextBin = path.join(localEnv.APP_DIR, "node_modules", "next", "dist", "bin", "next");
  server = spawn(process.execPath, [nextBin, "start", "-p", String(LOCAL_PORT), "-H", "127.0.0.1"], {
    cwd: localEnv.APP_DIR,
    env: { ...process.env, NODE_ENV: "production", APP_URL: BASE, MAIL_TRANSPORT: "outbox", SMTP_HOST: "", GMAIL_USER: "", GMAIL_APP_PASSWORD: "", TOGETHER_DISABLE_MAINTENANCE: "1", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  report.serverErrors ??= [];
  const onData = (d) => {
    log.write(d);
    for (const line of String(d).split(/\r?\n/)) if (/error|exception|unhandled|database rejected/i.test(line)) report.serverErrors.push(line.slice(0, 300));
  };
  server.stdout.on("data", onData);
  server.stderr.on("data", onData);
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not answer /api/health within 90 s");
}
async function stopNext() {
  if (!server) return;
  const s = server;
  server = null;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(s.pid), "/t", "/f"], { stdio: "ignore" });
  else s.kill("SIGTERM");
  await new Promise((r) => s.once("exit", r));
}
async function withDb(fn) {
  const { adminDatabaseUrl } = await import("../scripts/lib/env.mjs");
  const { default: postgres } = await import("postgres");
  const sql = postgres(adminDatabaseUrl(process.env, DB_NAME), { max: 1, onnotice: () => {} });
  try { return await fn(sql); } finally { await sql.end(); }
}

// ---------------------------------------------------------------- the people
// Profiles differ on purpose, so every search filter has a known right answer.
const CITY = (i) => (i < 6 ? "Bamberg" : "Berlin");
const LANGS = (i) => (i % 2 === 0 ? ["de", "en"] : ["en", "fr"]);
const BORN = (i) => (i < 7 ? "1995-05-05" : "1975-03-03"); // about 31 vs 51
const INTERESTS = (i) => (i < 5 ? ["gaming", "football", "music"] : ["reading", "travel", "music"]);
const GENDER = (i) => (i % 3 === 0 ? "female" : "male");

let users = [];
const posts = {};
const pairKey = (a, b) => [a.label, b.label].sort().join("-");
const friendPairs = new Set();

async function main() {
  console.log(`\nTen-user end-to-end test → ${BASE}  (${report.mode}, run ${run})\n`);
  if (LOCAL) await startLocal();
  users = Array.from({ length: N }, (_, i) => new Member(i));
  const U = (n) => users[n - 1]; // U(1) = u1

  console.log("Sign-up, sessions, onboarding, profiles");
  await step("10 visitors open the public site at the same time", async () => {
    const res = await Promise.all(users.flatMap((u) => ["/", "/signup", "/login"].map((p) => u.get(p))));
    const bad = res.filter((r) => r.status !== 200);
    assert(!bad.length, `statuses ${res.map((r) => r.status).join(",")}`);
    return `${res.length}× 200`;
  });
  await step("10 members sign up at the same time", async () => {
    const res = await all((u, i) => u.post("/api/auth/signup", {
      nickname: u.nickname, email: u.email, password: u.password, passwordConfirm: u.password,
      birthDate: BORN(i), residenceCountry: "DE", acceptTerms: true, acceptPrivacy: true,
    }));
    res.forEach((r, i) => { expect(r, 200, users[i].label); users[i].id = r.body.userId; });
    assert(new Set(users.map((u) => u.id)).size === N, "user ids not distinct");
  });
  await step("10 independent sessions, each belongs to its own member", async () => {
    const res = await all((u) => u.get("/api/auth/me"));
    res.forEach((r, i) => { expect(r, 200, users[i].label); assert(r.body.user?.id === users[i].id, `${users[i].label} sees ${r.body.user?.id}`); });
    const cookies = users.map((u) => u.cookies.get("tg_session"));
    assert(cookies.every(Boolean) && new Set(cookies).size === N, "session cookies missing or shared");
  });
  await step("10 members finish onboarding at the same time (different cities, languages, ages, interests)", async () => {
    const res = await all((u, i) => u.post("/api/onboarding", {
      city: CITY(i), countryCode: "DE", languages: LANGS(i), gender: GENDER(i), bio: `Ten-user test member ${i + 1}`,
      interests: INTERESTS(i), goals: ["find_friends"],
    }));
    res.forEach((r, i) => expect(r, 200, users[i].label));
  });
  await step("10 members load their own profile at the same time", async () => {
    const res = await all((u) => u.get("/api/profile/me"));
    res.forEach((r, i) => {
      expect(r, 200, users[i].label);
      const p = r.body.profile ?? r.body;
      assert(p.nickname === users[i].nickname, `${users[i].label} got profile ${p.nickname}`);
    });
  });
  await step("10 members open their live connection (personal stream)", async () => {
    await all(async (u) => { u.live = await u.stream(); assert(u.live.status === 200, `${u.label}: HTTP ${u.live.status}`); });
    return "10× ready";
  });

  console.log("\nFriend discovery (Find Friends)");
  const search = (u, body = {}) => u.post("/api/friends/search", body);
  const ours = (r) => (r.body.items ?? []).map((x) => x.id).filter((id) => users.some((u) => u.id === id));
  await step("10 searches at the same time: everyone finds the other 9 real members, never themselves", async () => {
    const res = await all((u) => search(u));
    res.forEach((r, i) => {
      expect(r, 200, users[i].label);
      const ids = (r.body.items ?? []).map((x) => x.id);
      assert(!ids.includes(users[i].id), `${users[i].label} found themselves`);
      const expected = users.filter((o) => o !== users[i]).map((o) => o.id);
      if (LOCAL) assert(sameSet(ids, expected), `${users[i].label} found ${labels(ids)}`);
      else assert(expected.every((id) => ids.includes(id)) || ids.length === 20, `${users[i].label} found ${labels(ours(r))}`);
      const shared = (r.body.items ?? []).filter((x) => x.sharedInterests?.length);
      assert(shared.length > 0, `${users[i].label}: no shared interests reported`);
    });
    return "9 each";
  });
  await step("search filters at the same time: city, language, age, interest, gender, combined", async () => {
    const cases = [
      [U(1), { city: "Berlin" }, (i) => CITY(i) === "Berlin"],
      [U(2), { languages: ["fr"] }, (i) => LANGS(i).includes("fr")],
      [U(3), { ageMax: 40 }, (i) => BORN(i) === "1995-05-05"],
      [U(4), { interests: ["reading"] }, (i) => INTERESTS(i).includes("reading")],
      [U(5), { gender: "female" }, (i) => GENDER(i) === "female"],
      [U(6), { city: "Bamberg", languages: ["fr"] }, (i) => CITY(i) === "Bamberg" && LANGS(i).includes("fr")],
      [U(7), { ageMin: 45, city: "Berlin" }, (i) => BORN(i) === "1975-03-03" && CITY(i) === "Berlin"],
    ];
    const res = await Promise.all(cases.map(([u, body]) => search(u, body)));
    res.forEach((r, k) => {
      const [u, body, want] = cases[k];
      expect(r, 200, u.label);
      const expected = users.filter((o) => o !== u && want(o.i)).map((o) => o.id);
      const got = LOCAL ? (r.body.items ?? []).map((x) => x.id) : ours(r);
      assert(sameSet(got, expected), `${u.label} ${JSON.stringify(body)}: got ${labels(got)}, expected ${labels(expected)}`);
    });
    const dist = await U(8).post("/api/friends/search", { distanceKm: 25 });
    assert(dist.status === 400, `distance search without location: HTTP ${dist.status}`);
    return `${cases.length} filters exact; distance without location → 400 with a message`;
  });
  await step("the discovery page (people, clubs, events) loads for all 10 at once", async () => {
    const res = await all((u) => u.get("/api/discover"));
    res.forEach((r, i) => expect(r, 200, users[i].label));
  });

  console.log("\nFriend requests");
  const ring = users.map((u, i) => [u, users[(i + 1) % N]]); // u1→u2 … u10→u1
  let requestIds = {};
  await step("10 friend requests at the same time + a mutual race (u1⇄u6) + a duplicate race (u3→u8 ×3); each recipient is told live", async () => {
    const since = performance.now();
    const calls = [
      ...ring.map(([a, b]) => () => a.post("/api/friends/requests", { targetId: b.id, source: "search" })),
      () => U(1).post("/api/friends/requests", { targetId: U(6).id, source: "search" }),
      () => U(6).post("/api/friends/requests", { targetId: U(1).id, source: "search" }),
      ...[0, 1, 2].map(() => () => U(3).post("/api/friends/requests", { targetId: U(8).id, source: "search" })),
    ];
    const res = await Promise.all(calls.map((f) => f()));
    res.slice(0, N).forEach((r, k) => { expect(r, 200, `${ring[k][0].label}→${ring[k][1].label}`); requestIds[pairKey(...ring[k])] = r.body.id; });
    const mutual = res.slice(N, N + 2).map((r) => r.body.status);
    assert(res.slice(N, N + 2).every((r) => r.status === 200), `mutual statuses ${res.slice(N, N + 2).map((r) => r.status)}`);
    assert(mutual.includes("friends"), `mutual race ended as ${mutual.join("/")}, expected one "friends"`);
    friendPairs.add(pairKey(U(1), U(6)));
    const dup = res.slice(N + 2).map((r) => r.status);
    assert(dup.filter((s) => s === 200).length === 1 && dup.every((s) => s < 500), `duplicate statuses ${dup}`);
    const ms = await Promise.all(ring.map(([, b]) => live(b.live, (e) => e.type === "notification" && e.data.type === "friend_request", "friend request", since)));
    await live(U(1).live, (e) => e.type === "notification" && e.data.type === "friend_accepted", "mutual friend", since).catch(() =>
      live(U(6).live, (e) => e.type === "notification" && e.data.type === "friend_accepted", "mutual friend", since));
    return `mutual → ${mutual.join("/")}; duplicates → ${dup.join("/")}; live in ${Math.min(...ms)}–${Math.max(...ms)} ms`;
  });
  if (LOCAL) await step("database: one pending request per pair, u1⇄u6 friends with no request left, u3→u8 stored once", async () => {
    await withDb(async (sql) => {
      const ids = users.map((u) => u.id);
      const pend = await sql`select from_user, to_user, count(*)::int as n from public.friend_requests where status = 'pending' and from_user = any(${ids}) group by 1, 2`;
      assert(pend.every((r) => r.n === 1), "duplicate pending requests");
      const between16 = pend.filter((r) => [r.from_user, r.to_user].sort().join() === [U(1).id, U(6).id].sort().join());
      assert(!between16.length, "u1⇄u6 still pending");
      assert(pend.length === N + 1, `${pend.length} pending, expected ${N + 1}`);
      const [{ n }] = await sql`select count(*)::int as n from public.friendships where user_a = least(${U(1).id}::uuid, ${U(6).id}::uuid) and user_b = greatest(${U(1).id}::uuid, ${U(6).id}::uuid)`;
      assert(n === 1, `u1⇄u6 friendships: ${n}`);
    });
  });
  await step("search updates: people with a pending request or friendship disappear from results", async () => {
    const res = await all((u) => search(u));
    res.forEach((r, i) => {
      const u = users[i];
      const ids = (r.body.items ?? []).map((x) => x.id);
      const hidden = [users[(i + 1) % N], users[(i - 1 + N) % N]];
      if (u === U(1)) hidden.push(U(6)); if (u === U(6)) hidden.push(U(1));
      if (u === U(3)) hidden.push(U(8)); if (u === U(8)) hidden.push(U(3));
      const leaked = hidden.filter((o) => ids.includes(o.id)).map((o) => o.label);
      assert(!leaked.length, `${u.label} still sees ${leaked.join(",")}`);
    });
  });
  await step("race: u8 accepts and declines u3's request while u3 cancels it, all at once → exactly one outcome", async () => {
    const inbox = await U(8).get("/api/friends/requests");
    const req = (inbox.body.incoming ?? []).find((x) => x.user?.id === U(3).id);
    assert(req, "u8 has no request from u3");
    const res = await Promise.all([
      U(8).patch(`/api/friends/requests/${req.id}`, { action: "accept" }),
      U(8).patch(`/api/friends/requests/${req.id}`, { action: "decline" }),
      U(3).patch(`/api/friends/requests/${req.id}`, { action: "cancel" }),
    ]);
    const ok = res.filter((r) => r.status === 200);
    assert(ok.length === 1, `statuses ${res.map((r) => r.status).join("/")}`);
    assert(res.every((r) => r.status === 200 || r.status === 400), `statuses ${res.map((r) => r.status).join("/")}`);
    const winner = ok[0].body.status;
    const friends = await U(3).get("/api/friends");
    const isFriend = (friends.body.items ?? []).some((f) => f.id === U(8).id);
    assert(isFriend === (winner === "friends"), `outcome ${winner} but friendship=${isFriend}`);
    if (isFriend) friendPairs.add(pairKey(U(3), U(8)));
    return `statuses ${res.map((r) => r.status).join("/")}, outcome "${winner}", friendship ${isFriend}`;
  });
  await step("10 answers at the same time: 5 accept, 5 decline; accepted senders are told live", async () => {
    const since = performance.now();
    const res = await Promise.all(ring.map(([a, b], k) => b.patch(`/api/friends/requests/${requestIds[pairKey(a, b)]}`, { action: k % 2 === 0 ? "accept" : "decline" })));
    res.forEach((r, k) => {
      expect(r, 200, `${ring[k][1].label} answering ${ring[k][0].label}`);
      assert(r.body.status === (k % 2 === 0 ? "friends" : "declined"), `${ring[k][1].label}: ${r.body.status}`);
      if (k % 2 === 0) friendPairs.add(pairKey(...ring[k]));
    });
    const ms = await Promise.all(ring.filter((_, k) => k % 2 === 0).map(([a]) => live(a.live, (e) => e.type === "notification" && e.data.type === "friend_accepted", "request accepted", since)));
    const again = await ring[1][1].patch(`/api/friends/requests/${requestIds[pairKey(...ring[1])]}`, { action: "accept" });
    assert(again.status === 400, `answering a handled request again: HTTP ${again.status}`);
    return `live in ${Math.min(...ms)}–${Math.max(...ms)} ms; re-answering → 400`;
  });
  await step("friend lists match on both sides; nobody has a request left", async () => {
    const [lists, inboxes] = await Promise.all([all((u) => u.get("/api/friends")), all((u) => u.get("/api/friends/requests"))]);
    users.forEach((u, i) => {
      const got = (lists[i].body.items ?? []).map((f) => f.id);
      const want = users.filter((o) => o !== u && friendPairs.has(pairKey(u, o))).map((o) => o.id);
      assert(sameSet(got, want), `${u.label} friends ${labels(got)}, expected ${labels(want)}`);
      assert(!(inboxes[i].body.incoming ?? []).length && !(inboxes[i].body.outgoing ?? []).length, `${u.label} still has requests`);
    });
    return `${friendPairs.size} friendships: ${[...friendPairs].join(" ")}`;
  });

  console.log("\nPlanet (live matching)");
  await step("u2 and u7 search on Planet at the same time and are matched live with each other", async () => {
    const since = performance.now();
    const start = await Promise.all([U(2).post("/api/planet", {}), U(7).post("/api/planet", {})]);
    start.forEach((r, k) => expect(r, 200, ["u2", "u7"][k]));
    let state = start.map((r) => r.body);
    const until = Date.now() + 20_000;
    while (!state.every((s) => s.status === "matched") && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 1000));
      state = (await Promise.all([U(2).get("/api/planet"), U(7).get("/api/planet")])).map((r) => r.body);
    }
    assert(state.every((s) => s.status === "matched"), `states ${state.map((s) => s.status).join("/")}`);
    assert(state[0].match.other.id === U(7).id && state[1].match.other.id === U(2).id, "matched with someone else");
    assert(state[0].match.id === state[1].match.id, "two different matches");
    const ms = await Promise.race([
      live(U(2).live, (e) => e.type === "planet" && e.data.event === "matched", "planet match", since),
      live(U(7).live, (e) => e.type === "planet" && e.data.event === "matched", "planet match", since),
    ]);
    U(2).planet = state[0].match;
    return `compatibility ${state[0].match.compatibility}, live event in ${ms} ms`;
  });
  await step("both accept the Planet match at the same time → friends with a chat; the other is told live", async () => {
    const since = performance.now();
    const id = U(2).planet.id;
    const res = await Promise.all([U(2).patch(`/api/planet/matches/${id}`, { decision: "accept" }), U(7).patch(`/api/planet/matches/${id}`, { decision: "accept" })]);
    res.forEach((r, k) => expect(r, 200, ["u2", "u7"][k]));
    const final = await U(2).get(`/api/planet/matches/${id}`);
    assert(final.body.match?.status === "friends", `match status ${final.body.match?.status}`);
    const friends = await U(7).get("/api/friends");
    assert((friends.body.items ?? []).some((f) => f.id === U(2).id), "not friends after both accepted");
    friendPairs.add(pairKey(U(2), U(7)));
    await live(U(2).live, (e) => e.type === "planet" || e.type === "inbox", "planet decision", since);
    return `conversation ${final.body.match.conversationId ? "opened" : "missing"}`;
  });

  await step("Planet under contention: 4 more members search and poll at the same time for 8 rounds → no errors, every match is mutual and one-to-one", async () => {
    const group = [U(3), U(4), U(5), U(6)];
    const start = await Promise.all(group.map((u) => u.post("/api/planet", {})));
    start.forEach((r, k) => expect(r, 200, group[k].label));
    const statuses = start.map((r) => r.status);
    let state = start.map((r) => r.body);
    for (let round = 0; round < 8 && !state.every((s) => s.status === "matched"); round++) {
      await new Promise((r) => setTimeout(r, 700));
      const res = await Promise.all(group.flatMap((u) => [u.get("/api/planet"), u.get("/api/planet")]));
      statuses.push(...res.map((r) => r.status));
      state = group.map((_, k) => res[k * 2 + 1].body);
    }
    assert(statuses.every((s) => s === 200), `statuses ${[...new Set(statuses)].join("/")}`);
    const matched = group.map((u, k) => [u, state[k].match]).filter(([, m]) => m);
    for (const [u, m] of matched) {
      const other = group.find((o) => o.id === m.other.id);
      assert(other, `${u.label} matched outside the group`);
      const back = state[group.indexOf(other)].match;
      assert(back?.id === m.id && back.other.id === u.id, `${u.label}↔${other.label} not mutual`);
      assert(!friendPairs.has(pairKey(u, other)), `${u.label} matched an existing friend`);
    }
    await Promise.all(matched.map(([u, m]) => u.patch(`/api/planet/matches/${m.id}`, { decision: "decline" })));
    await Promise.all(group.map((u) => u.req("DELETE", "/api/planet")));
    return `${statuses.length} requests all 200, ${matched.length / 2} mutual matches (then declined)`;
  });

  console.log("\nConversations and live messages");
  const pairs = [...friendPairs].map((k) => k.split("-").map((l) => users.find((u) => u.label === l)));
  await step(`race: all ${pairs.length} friend pairs open their chat at once, both sides twice → one chat per pair`, async () => {
    const calls = pairs.flatMap(([a, b]) => [[a, b], [b, a], [a, b], [b, a]]);
    const res = await Promise.all(calls.map(([from, to]) => from.post("/api/conversations", { type: "direct", userId: to.id })));
    assert(res.every((r) => r.status === 200), `statuses ${res.map((r) => r.status).join(",")}`);
    pairs.forEach(([a, b], k) => {
      const ids = new Set(res.slice(k * 4, k * 4 + 4).map((r) => r.body.id));
      assert(ids.size === 1, `${a.label}–${b.label}: ${ids.size} chats`);
      a.chats[b.label] = b.chats[a.label] = [...ids][0];
    });
    return `${calls.length}× 200, ${pairs.length} chats`;
  });
  await step("every member opens a live stream for each of their chats", async () => {
    await all(async (u) => {
      u.convStreams = {};
      for (const [other, id] of Object.entries(u.chats)) {
        const s = await u.stream(`conversation=${id}`);
        assert(s.status === 200, `${u.label} chat with ${other}: HTTP ${s.status}`);
        u.convStreams[id] = s;
      }
    });
    return `${users.reduce((n, u) => n + Object.keys(u.chats).length, 0)} chat streams`;
  });
  const sent = []; // { from, to, conv, body, id }
  await step("everyone sends 3 messages into each of their chats, all at the same time; each sender gets back its own message", async () => {
    const jobs = [];
    for (const u of users) for (const [otherLabel, conv] of Object.entries(u.chats)) for (let r = 1; r <= 3; r++) {
      jobs.push({ from: u, to: users.find((o) => o.label === otherLabel), conv, body: `${run} ${u.label}→${otherLabel} #${r}` });
    }
    const t0 = performance.now();
    const res = await Promise.all(jobs.map((j) => j.from.post(`/api/conversations/${j.conv}/messages`, { body: j.body })));
    res.forEach((r, k) => {
      const j = jobs[k];
      expect(r, 200, `${j.from.label}→${j.to.label}`);
      const m = r.body.message ?? r.body;
      assert(m.body === j.body && m.sender?.id === j.from.id, `${j.from.label} sent "${j.body}" but got back "${m.body}" from ${m.sender?.id === j.from.id ? "self" : "someone else"}`);
      j.id = m.id;
      j.since = t0;
      sent.push(j);
    });
    const ms = res.map((r) => r.ms);
    return `${jobs.length} messages, p50 ${pct(ms, 0.5)} ms, p95 ${pct(ms, 0.95)} ms`;
  });
  await step("every message reaches the recipient live (inbox) and both chat streams, without refreshing", async () => {
    const inbox = await Promise.all(sent.map((j) => live(j.to.live, (e) => e.type === "inbox" && e.data.conversationId === j.conv, "inbox", j.since)));
    const topic = await Promise.all(sent.flatMap((j) => [j.to, j.from].map((u) => live(u.convStreams[j.conv], (e) => e.type === "message" && e.data.id === j.id, "chat message", j.since))));
    return `inbox p50 ${pct(inbox, 0.5)} ms / max ${Math.max(...inbox)} ms; chat stream p50 ${pct(topic, 0.5)} ms / max ${Math.max(...topic)} ms`;
  });
  await step("each chat holds exactly its messages, once each, with the right sender (checked from both sides)", async () => {
    const checks = await Promise.all(users.flatMap((u) => Object.entries(u.chats).map(async ([otherLabel, conv]) => {
      const r = await u.get(`/api/conversations/${conv}/messages`);
      expect(r, 200, `${u.label} chat ${otherLabel}`);
      const items = (r.body.items ?? []).filter((m) => m.kind === "text");
      const want = sent.filter((j) => j.conv === conv);
      const bodies = items.map((m) => m.body);
      assert(bodies.length === new Set(bodies).size, `${u.label}/${otherLabel}: duplicated messages`);
      assert(sameSet(bodies, want.map((j) => j.body)), `${u.label}/${otherLabel}: ${bodies.length} messages, expected ${want.length}`);
      for (const m of items) assert(m.sender?.id === want.find((j) => j.body === m.body).from.id, `wrong sender on "${m.body}"`);
      return items.length;
    })));
    return `${checks.length} chat views, ${checks.reduce((a, b) => a + b, 0)} messages`;
  });
  if (LOCAL) await step("database: message rows match what was sent (no extra, no missing, correct conversation)", async () => {
    await withDb(async (sql) => {
      const rows = await sql`select id, conversation_id, sender_id, body from public.messages where kind = 'text' and sender_id = any(${users.map((u) => u.id)})`;
      assert(rows.length === sent.length, `${rows.length} rows, ${sent.length} sent`);
      for (const j of sent) {
        const r = rows.find((x) => x.id === j.id);
        assert(r && r.conversation_id === j.conv && r.sender_id === j.from.id && r.body === j.body, `row for "${j.body}" wrong`);
      }
    });
  });
  await step("read receipts: each recipient marks their chats read, the sender sees it live", async () => {
    const since = performance.now();
    const reads = users.flatMap((u) => Object.values(u.chats).map((conv) => [u, conv]));
    const res = await Promise.all(reads.map(([u, conv]) => u.post(`/api/conversations/${conv}/read`)));
    res.forEach((r) => expect(r, 200));
    const ms = await Promise.all(reads.map(([u, conv]) => {
      const other = users.find((o) => o !== u && o.chats && Object.values(o.chats).includes(conv));
      return live(other.convStreams[conv], (e) => e.type === "read" && e.data.userId === u.id, "read receipt", since);
    }));
    return `${reads.length} receipts, max ${Math.max(...ms)} ms`;
  });
  await step("outsiders can't read, write or listen to someone else's chat", async () => {
    const conv = U(1).chats[U(2).label] ?? Object.values(U(1).chats)[0];
    const outsider = users.find((u) => !Object.values(u.chats).includes(conv));
    const [read, write, listen] = await Promise.all([
      outsider.get(`/api/conversations/${conv}/messages`),
      outsider.post(`/api/conversations/${conv}/messages`, { body: "let me in" }),
      outsider.stream(`conversation=${conv}`).then((s) => s.status),
    ]);
    assert([403, 404].includes(read.status) && [403, 404].includes(write.status) && listen === 403, `read ${read.status}, write ${write.status}, listen ${listen}`);
    return `${outsider.label}: read ${read.status}, write ${write.status}, listen ${listen}`;
  });
  await step("connection drop: u1 goes offline, gets a message, reconnects and finds it; live delivery resumes", async () => {
    const [friendLabel, conv] = Object.entries(U(1).chats)[0];
    const friend = users.find((u) => u.label === friendLabel);
    U(1).live.close();
    U(1).convStreams[conv].close();
    const offline = await friend.post(`/api/conversations/${conv}/messages`, { body: `${run} while u1 was offline` });
    expect(offline, 200, "send while offline");
    sent.push({ from: friend, to: U(1), conv, body: `${run} while u1 was offline`, id: (offline.body.message ?? offline.body).id });
    const badges = await U(1).get("/api/badges");
    assert(badges.body.messages > 0, `unread badge ${badges.body.messages}`);
    U(1).live = await U(1).stream();
    U(1).convStreams[conv] = await U(1).stream(`conversation=${conv}`);
    const hist = await U(1).get(`/api/conversations/${conv}/messages`);
    assert((hist.body.items ?? []).some((m) => m.body === `${run} while u1 was offline`), "missed message not in history");
    const since = performance.now();
    const body = `${run} after u1 came back`;
    const back = await friend.post(`/api/conversations/${conv}/messages`, { body });
    expect(back, 200);
    sent.push({ from: friend, to: U(1), conv, body, id: (back.body.message ?? back.body).id });
    const ms = await live(U(1).live, (e) => e.type === "inbox" && e.data.conversationId === conv, "inbox after reconnect", since);
    return `unread badge ${badges.body.messages}, live again in ${ms} ms`;
  });

  console.log("\nPosts, likes, comments, notifications");
  await step("10 members post at the same time", async () => {
    const res = await all((u) => u.post("/api/posts", { type: "text", body: `Ten-user test ${run}: hello from ${u.label}`, categoryId: "music" }));
    res.forEach((r, i) => { expect(r, 200, users[i].label); posts[users[i].label] = r.body.id; });
  });
  await step("10 members browse the feed at the same time and see posts by others", async () => {
    const res = await all((u) => u.get("/api/feed?tab=nearby"));
    const seen = res.map((r, i) => {
      expect(r, 200, users[i].label);
      const ids = new Set((r.body.items ?? []).map((p) => p.id));
      return users.filter((o) => o !== users[i] && ids.has(posts[o.label])).length;
    });
    assert(seen.every((n) => n >= 1), `posts by others seen: ${seen.join(",")}`);
    return `posts by others seen per member: ${seen.join(",")}`;
  });
  await step("20 likes and 10 comments at the same time; authors are told live; counts consistent", async () => {
    const since = performance.now();
    const likes = users.flatMap((u, i) => [1, 2].map((d) => () => u.post(`/api/posts/${posts[users[(i + d) % N].label]}/like`)));
    const comments = users.map((u, i) => () => u.post(`/api/posts/${posts[users[(i + 1) % N].label]}/comments`, { body: `Nice one from ${u.label}` }));
    const res = await Promise.all([...likes, ...comments].map((f) => f()));
    assert(res.every((r) => r.status === 200), `statuses ${[...new Set(res.map((r) => r.status))]}`);
    const ms = await Promise.all(users.map((u) => live(u.live, (e) => e.type === "notification" && ["like", "comment"].includes(e.data.type), "like/comment", since)));
    const check = await all((u) => u.get(`/api/posts/${posts[u.label]}`));
    check.forEach((r, i) => {
      const c = (r.body.post ?? r.body).counts;
      assert(c?.likes === 2 && c?.comments === 1, `${users[i].label}'s post: ${JSON.stringify(c)}`);
    });
    return `each post 2 likes + 1 comment; live in max ${Math.max(...ms)} ms`;
  });
  await step("notification lists and badges are correct for all 10", async () => {
    const [lists, badges] = await Promise.all([all((u) => u.get("/api/notifications")), all((u) => u.get("/api/badges"))]);
    users.forEach((u, i) => {
      expect(lists[i], 200, u.label);
      const items = lists[i].body.items ?? [];
      const types = new Set(items.map((n) => n.type));
      assert(types.has("like") && types.has("comment"), `${u.label}: ${[...types]}`);
      const foreign = items.filter((n) => n.actor && !users.some((o) => o.id === n.actor.id));
      assert(!foreign.length, `${u.label}: notifications from unknown actors`);
      assert(badges[i].body.notifications > 0, `${u.label}: badge ${badges[i].body.notifications}`);
    });
  });

  console.log("\nSafety");
  await step("blocking: u10 blocks u9 → friendship ends, no messages, no requests, hidden from each other's search", async () => {
    const [a, b] = [U(9), U(10)];
    let conv = a.chats[b.label];
    if (!conv) {
      const r = await a.post("/api/conversations", { type: "direct", userId: b.id });
      conv = r.status === 200 ? r.body.id : null;
    }
    expect(await b.post(`/api/members/${a.id}/block`), 200, "block");
    const [msg, req, sa, sb, fr] = await Promise.all([
      conv ? a.post(`/api/conversations/${conv}/messages`, { body: "are you there?" }) : Promise.resolve({ status: 403 }),
      a.post("/api/friends/requests", { targetId: b.id, source: "profile" }),
      search(a), search(b), a.get("/api/friends"),
    ]);
    assert(msg.status >= 400 && msg.status < 500, `message after block: HTTP ${msg.status}`);
    assert(req.status >= 400 && req.status < 500, `request after block: HTTP ${req.status}`);
    assert(!(sa.body.items ?? []).some((x) => x.id === b.id) && !(sb.body.items ?? []).some((x) => x.id === a.id), "visible in search");
    assert(!(fr.body.items ?? []).some((f) => f.id === b.id), "still friends");
    friendPairs.delete(pairKey(a, b));
    const rep = await a.post("/api/reports", { targetType: "user", targetId: b.id, reason: "spam", details: "ten-user test report" });
    assert(rep.status === 200, `report: HTTP ${rep.status}`);
    return `message ${msg.status}, request ${req.status}, report 200`;
  });

  console.log("\nLoad (everything at once)");
  await step("10 feeds + 10 searches + 10 profile edits + 10 messages + 10 inbox loads at the same moment", async () => {
    const msgUsers = users.filter((u) => Object.keys(u.chats).length && u !== U(9) && u !== U(10));
    const ops = [
      ...users.map((u) => ["feed", () => u.get("/api/feed?tab=nearby")]),
      ...users.map((u) => ["search", () => search(u)]),
      ...users.map((u) => ["profile", () => u.patch("/api/profile/me", { bio: `Ten-user test member ${u.i + 1}, edited ${run}` })]),
      ...msgUsers.map((u, k) => ["message", () => {
        const conv = Object.values(u.chats)[0];
        return u.post(`/api/conversations/${conv}/messages`, { body: `${run} load ${u.label} ${k}` });
      }]),
      ...users.map((u) => ["inbox", () => u.get("/api/conversations")]),
    ];
    const res = await Promise.all(ops.map(([, f]) => f()));
    const by = {};
    res.forEach((r, k) => { (by[ops[k][0]] ??= []).push(r); });
    const bad = res.filter((r) => r.status !== 200);
    assert(!bad.length, `failed: ${bad.map((r) => r.status).join(",")}`);
    return Object.entries(by).map(([k, rs]) => `${k} ${rs.length}× p50 ${pct(rs.map((r) => r.ms), 0.5)}/max ${Math.max(...rs.map((r) => r.ms))} ms`).join("; ");
  });

  if (LOCAL) {
    console.log("\nServer restart");
    await step("server restart: sessions survive, live streams reconnect, a message after the restart arrives live", async () => {
      for (const u of users) u.closeStreams();
      await stopNext();
      await startNext();
      const me = await all((u) => u.get("/api/auth/me"));
      me.forEach((r, i) => assert(r.status === 200 && r.body.user?.id === users[i].id, `${users[i].label} lost the session (${r.status})`));
      await all(async (u) => { u.live = await u.stream(); });
      const [a, b] = [U(1), users.find((u) => u.label === Object.keys(U(1).chats)[0])];
      const since = performance.now();
      const body = `${run} after restart`;
      const r = await b.post(`/api/conversations/${a.chats[b.label]}/messages`, { body });
      expect(r, 200);
      sent.push({ from: b, to: a, conv: a.chats[b.label], body, id: (r.body.message ?? r.body).id });
      const ms = await live(a.live, (e) => e.type === "inbox", "inbox after restart", since);
      return `10 sessions valid, live in ${ms} ms`;
    });
  }

  console.log("\nLog out, log in, history");
  await step("10 members log out at the same time; old sessions stop working (API and live stream)", async () => {
    for (const u of users) u.closeStreams();
    const old = users.map((u) => new Map(u.cookies));
    const res = await all((u) => u.post("/api/auth/logout"));
    res.forEach((r, i) => expect(r, 200, users[i].label));
    const ghosts = users.map((u, i) => Object.assign(new Member(u.i), { cookies: old[i], ip: u.ip }));
    const me = await Promise.all(ghosts.map((g) => g.get("/api/auth/me")));
    me.forEach((r, i) => assert(r.status === 401 || !r.body?.user, `${users[i].label}'s old cookie still works (${r.status})`));
    const s = await ghosts[0].stream();
    assert(s.status === 401, `live stream with old cookie: HTTP ${s.status}`);
  });
  await step("10 members log in again at the same time; every message is still there", async () => {
    const res = await all((u) => u.post("/api/auth/login", { email: u.email, password: u.password }));
    res.forEach((r, i) => expect(r, 200, `login ${users[i].label}`));
    const checks = await Promise.all(users.flatMap((u) => Object.values(u.chats).map(async (conv) => {
      const r = await u.get(`/api/conversations/${conv}/messages`);
      if (r.status !== 200) return { u, conv, missing: -1 };
      const bodies = new Set((r.body.items ?? []).map((m) => m.body));
      return { u, conv, missing: sent.filter((j) => j.conv === conv && !bodies.has(j.body)).length };
    })));
    const lost = checks.filter((c) => c.missing !== 0);
    // u10 blocked u9: u10 no longer sees u9's messages, u9 can still open the chat. Everything else must be complete.
    const real = lost.filter((c) => !(c.u === U(10) && c.conv === U(10).chats[U(9).label]));
    assert(!real.length, real.map((c) => `${c.u.label}: ${c.missing} missing`).join(", "));
    return `${checks.length} chat histories intact`;
  });

  console.log("\nPrivacy");
  await step("nobody received another member's e-mail address or password (API responses and live events)", async () => {
    for (const u of users) for (const o of users) {
      if (o === u) continue;
      assert(!u.seen.some((t) => t.includes(o.email) || t.includes(o.password)), `${u.label} received ${o.label}'s e-mail/password`);
    }
    return `${users.reduce((n, u) => n + u.seen.length, 0)} responses and events checked`;
  });
  await step("a member can't change someone else's account, plan, profile or messages", async () => {
    const [a, b] = [U(1), U(2)];
    const forged = await a.patch("/api/profile/me", { plan: "club", role: "admin", userId: b.id, nickname: undefined });
    const me = await a.get("/api/auth/me");
    assert(me.body.user.plan === "free" && !["admin", "owner"].includes(me.body.user.role), `plan ${me.body.user.plan}, role ${me.body.user.role}`);
    const theirMsg = sent.find((j) => j.from === b);
    const [edit, del] = await Promise.all([
      a.patch(`/api/messages/${theirMsg.id}`, { body: "edited by someone else" }),
      a.req("DELETE", `/api/messages/${theirMsg.id}`),
    ]);
    assert([403, 404].includes(edit.status), `editing someone else's message: HTTP ${edit.status}`);
    assert([403, 404].includes(del.status), `deleting someone else's message: HTTP ${del.status}`);
    return `profile forge → ${forged.status} (ignored), edit ${edit.status}, delete ${del.status}`;
  });

  await cleanup();
}

async function cleanup() {
  console.log("\nCleanup");
  await step("10 members delete their accounts at the same time", async () => {
    for (const u of users) u.closeStreams();
    const res = await all((u) => u.post("/api/account/delete", { password: u.password, confirm: "DELETE" }));
    res.forEach((r, i) => expect(r, 200, users[i].label));
    users.forEach((u) => { u.deleted = true; });
  });
  if (LOCAL) await step("database: no row anywhere still points to a deleted member", async () => {
    const ids = users.map((u) => u.id);
    return withDb(async (sql) => {
      const cols = await sql`
        select c.table_name, c.column_name from information_schema.columns c
          join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
         where c.table_schema = 'public' and c.data_type = 'uuid'`;
      const left = [];
      let evidence = 0;
      for (const { table_name, column_name } of cols) {
        // Reports are moderation evidence and outlive both accounts (as reported messages keep their text).
        // They may only keep the bare target id, nothing that names the person.
        if (table_name === "reports" && column_name === "target_id") {
          const [{ n, named }] = await sql`select count(*)::int as n, count(target_user_id)::int as named from public.reports where target_id = any(${ids}::uuid[])`;
          assert(named === 0, `${named} reports still name a deleted member`);
          evidence = n;
          continue;
        }
        const [{ n }] = await sql`select count(*)::int as n from ${sql("public." + table_name)} where ${sql(column_name)} = any(${ids}::uuid[])`;
        if (n) left.push(`${table_name}.${column_name}: ${n}`);
      }
      assert(!left.length, `left behind: ${left.join(", ")}`);
      return `${cols.length} uuid columns checked, 0 references (${evidence} report kept as moderation evidence, anonymised)`;
    });
  });
}

function summarise() {
  const byStatus = {};
  for (const r of report.requests) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const ms = report.requests.map((r) => r.ms);
  const per = {};
  for (const r of report.requests) (per[`${r.method} ${r.path}`] ??= []).push(r.ms);
  const liveMs = report.live.map((l) => l.ms);
  report.summary = {
    passed: results.pass, failed: results.fail, requests: report.requests.length, byStatus,
    serverErrors5xx: report.requests.filter((r) => r.status >= 500).length,
    latencyMs: { p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: Math.max(...ms) },
    liveDeliveryMs: liveMs.length ? { events: liveMs.length, p50: pct(liveMs, 0.5), p95: pct(liveMs, 0.95), max: Math.max(...liveMs) } : null,
    slowestEndpointsP95: Object.entries(per).map(([k, v]) => [k, pct(v, 0.95), v.length]).sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
  report.finished = new Date().toISOString();
  const s = report.summary;
  console.log(`\n${s.passed} passed, ${s.failed} failed · ${s.requests} requests · statuses ${JSON.stringify(byStatus)} · p50 ${s.latencyMs.p50} ms, p95 ${s.latencyMs.p95} ms, max ${s.latencyMs.max} ms`);
  if (s.liveDeliveryMs) console.log(`live delivery: ${s.liveDeliveryMs.events} events, p50 ${s.liveDeliveryMs.p50} ms, p95 ${s.liveDeliveryMs.p95} ms, max ${s.liveDeliveryMs.max} ms`);
  console.log(`slowest endpoints (p95 ms, count): ${s.slowestEndpointsP95.map(([k, p, n]) => `${k} ${p} (${n})`).join("; ")}`);
  if (report.serverErrors?.length) console.log(`server log lines mentioning errors: ${report.serverErrors.length} (see report)`);
  const dir = path.join(process.cwd(), "data", "logs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `ten-user-e2e-${report.started.replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`report: ${file}`);
}

try {
  await main();
} catch (e) {
  results.fail++;
  report.workflows.push({ name: "setup", ok: false, error: e.message });
  console.error(`\n✗ ${e.message}`);
} finally {
  for (const u of users) u.closeStreams();
  // A failure half-way: delete the throw-away accounts anyway, so nothing is left behind.
  const left = users.filter((u) => u.id && !u.deleted);
  if (left.length) {
    await Promise.allSettled(left.map(async (u) => {
      if (!u.cookies.size) await u.post("/api/auth/login", { email: u.email, password: u.password });
      await u.post("/api/account/delete", { password: u.password, confirm: "DELETE" });
    }));
    report.notes.push(`cleanup after a failure for ${left.length} accounts`);
  }
  await stopNext();
  summarise();
  if (db?.stop) await db.stop().catch(() => {});
  process.exit(results.fail ? 1 : 0);
}
