#!/usr/bin/env node
/**
 * Five-user smoke test: five separate members use TOGETHER at the same time.
 *
 *   node tests/five-user-smoke.mjs --local
 *       builds nothing: runs the existing production build (`npm run build`) with `next start`
 *       on 127.0.0.1:3196 against a separate embedded database (together_smoke), restarts the
 *       server half-way to prove the data persists, and cleans up after itself.
 *
 *   node tests/five-user-smoke.mjs --base https://<your-service>.onrender.com [--keep state.json]
 *   node tests/five-user-smoke.mjs --base https://<your-service>.onrender.com --resume state.json
 *       runs against a deployed server. Accounts are throw-away (smoke-…@e2e.together.test) and
 *       delete themselves through the normal "delete my account" API at the end, so no other
 *       member's data is touched. With --keep the accounts stay so you can restart the service
 *       on Render; --resume then checks the data survived the restart and deletes them.
 *
 * Every step runs for all five members at once (Promise.all). The report lists each workflow,
 * the HTTP statuses seen, server errors (5xx) and request timings, and is written to
 * data/logs/five-user-smoke-<time>.json.
 *
 * Production rate limits allow exactly 5 sign-ups and 5 account deletions per IP and hour,
 * so on a live server run it at most once an hour from the same connection.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const LOCAL = argv.includes("--local");
const KEEP = arg("--keep");
const RESUME = arg("--resume");
const LOCAL_PORT = 3196;
let BASE = (LOCAL ? `http://127.0.0.1:${LOCAL_PORT}` : (arg("--base") ?? process.env.BASE_URL ?? "")).replace(/\/$/, "");
if (!BASE) {
  console.error("Give --local, or --base <public URL> (e.g. the onrender.com address Render shows).");
  process.exit(2);
}
const N = 5;
const run = crypto.randomBytes(3).toString("hex");

// ---------------------------------------------------------------- report
const report = { base: BASE, mode: LOCAL ? "local production build" : "remote", started: new Date().toISOString(), users: N, workflows: [], requests: [], notes: [] };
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

// ---------------------------------------------------------------- client
class Member {
  constructor(i) {
    this.i = i;
    this.label = `u${i + 1}`;
    this.cookies = new Map();
    // Only a local server honours this (one trusted proxy hop = our own header); on Render the proxy appends the real address.
    this.ip = `10.77.${crypto.randomInt(1, 250)}.${i + 1}`;
    this.nickname = `smoke_${run}_${i + 1}`;
    this.email = `smoke-${run}-${i + 1}@e2e.together.test`;
    this.password = `Smoke-${crypto.randomBytes(9).toString("base64url")}9a`;
    this.seen = []; // every response body this member received, to check nobody sees another member's private data
  }
  async req(method, url, body, opts = {}) {
    const headers = { Origin: BASE, ...(LOCAL ? { "X-Forwarded-For": this.ip } : {}), ...(opts.headers ?? {}) };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    let payload;
    if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    const t0 = performance.now();
    let res;
    try {
      res = await fetch(BASE + url, { method, headers, body: payload, redirect: "manual", signal: AbortSignal.timeout(60_000) });
    } catch (e) {
      report.requests.push({ user: this.label, method, path: template(url), status: 0, ms: Math.round(performance.now() - t0), error: e.message });
      throw new Error(`${method} ${url}: ${e.message}`);
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [k, ...v] = pair.split("=");
      const value = v.join("=");
      if (value) this.cookies.set(k.trim(), value); else this.cookies.delete(k.trim());
    }
    const type = res.headers.get("content-type") ?? "";
    const text = await res.text();
    const ms = Math.round(performance.now() - t0);
    report.requests.push({ user: this.label, method, path: template(url), status: res.status, ms });
    this.seen.push(text);
    let out = text;
    if (type.includes("json")) { try { out = JSON.parse(text); } catch { out = text; } }
    return { status: res.status, body: out, headers: res.headers, ms };
  }
  get(u) { return this.req("GET", u); }
  post(u, b = {}) { return this.req("POST", u, b); }
  patch(u, b) { return this.req("PATCH", u, b); }
}
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const template = (url) => url.split("?")[0].replace(UUID, ":id").replace(/smoke_[0-9a-f]+_\d/g, ":nickname");

// ---------------------------------------------------------------- local server (production build, separate database)
let server = null;
let db = null;
let localEnv = null;
async function startLocal() {
  const { loadEnv, APP_DIR, dataDir } = await import("../scripts/lib/env.mjs");
  const { startEmbeddedPostgres, migrate } = await import("../scripts/lib/database.mjs");
  if (!loadEnv()) throw new Error("04_APP/.env.local is missing: run npm run together once first.");
  if (process.env.DATABASE_MODE === "external") throw new Error("--local needs the embedded database (DATABASE_MODE is external).");
  if (!fs.existsSync(path.join(APP_DIR, ".next", "BUILD_ID"))) throw new Error("No production build: run npm run build first.");
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = "/together_smoke";
  Object.assign(process.env, { DB_NAME: "together_smoke", DATABASE_URL: url.href, STORAGE_DRIVER: "local", CLOUDINARY_URL: "", CLOUDINARY_CLOUD_NAME: "" });
  db = await startEmbeddedPostgres(process.env);
  // Fresh throw-away database on every run (nothing else uses together_smoke), migrated like production.
  const { adminDatabaseUrl } = await import("../scripts/lib/env.mjs");
  const { default: postgres } = await import("postgres");
  const admin = postgres(adminDatabaseUrl(process.env, "postgres"), { max: 1, onnotice: () => {} });
  try { await admin.unsafe("drop database if exists together_smoke with (force)"); } finally { await admin.end(); }
  await migrate(process.env, { log: () => {} });
  localEnv = { APP_DIR, logDir: path.join(dataDir(process.env), "logs") };
  fs.mkdirSync(localEnv.logDir, { recursive: true });
  await startNext();
}
async function startNext() {
  const log = fs.createWriteStream(path.join(localEnv.logDir, "five-user-smoke-server.log"), { flags: "a" });
  const nextBin = path.join(localEnv.APP_DIR, "node_modules", "next", "dist", "bin", "next");
  server = spawn(process.execPath, [nextBin, "start", "-p", String(LOCAL_PORT), "-H", "127.0.0.1"], {
    cwd: localEnv.APP_DIR,
    env: { ...process.env, NODE_ENV: "production", APP_URL: BASE, MAIL_TRANSPORT: "outbox", SMTP_HOST: "", GMAIL_USER: "", GMAIL_APP_PASSWORD: "", TOGETHER_DISABLE_MAINTENANCE: "1", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.serverErrors = [];
  const onData = (d) => {
    log.write(d);
    for (const line of String(d).split(/\r?\n/)) if (/error|exception|unhandled|database rejected/i.test(line)) server.serverErrors.push(line.slice(0, 300));
  };
  server.stdout.on("data", onData);
  server.stderr.on("data", onData);
  report.serverErrors ??= [];
  const child = server;
  child.on("exit", () => report.serverErrors.push(...child.serverErrors));
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("production server did not answer /api/health within 90 s");
}
async function stopNext() {
  if (!server) return;
  const s = server;
  server = null;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(s.pid), "/t", "/f"], { stdio: "ignore" });
  else s.kill("SIGTERM");
  await new Promise((r) => s.once("exit", r));
}

// ---------------------------------------------------------------- the test
let users = [];
const posts = {};

async function main() {
  console.log(`\nFive-user smoke test → ${BASE}  (${report.mode}, run ${run})\n`);
  if (LOCAL) await startLocal();

  if (RESUME) return resume();
  users = Array.from({ length: N }, (_, i) => new Member(i));

  console.log("Public pages");
  await step("5 visitors open the public site at the same time", async () => {
    const paths = ["/", "/signup", "/login", "/robots.txt", "/sitemap.xml", "/api/health"];
    const res = await all((u) => Promise.all(paths.map((p) => u.get(p))));
    const bad = res.flat().map((r, k) => ({ r, p: paths[k % paths.length] })).filter(({ r }) => r.status !== 200);
    assert(!bad.length, bad.map(({ r, p }) => `${p} → ${r.status}`).join(", "));
    return `${res.flat().length} requests, all 200`;
  });

  console.log("\nAccounts (simultaneous)");
  await step("5 members sign up at the same time", async () => {
    const res = await all((u) => u.post("/api/auth/signup", {
      nickname: u.nickname, email: u.email, password: u.password, passwordConfirm: u.password,
      birthDate: "1995-05-05", residenceCountry: "DE", acceptTerms: true, acceptPrivacy: true,
    }));
    res.forEach((r, i) => { expect(r, 200, users[i].label); users[i].id = r.body.userId; });
    assert(new Set(users.map((u) => u.id)).size === N, "user ids not distinct");
  });
  await step("each session belongs to its own member", async () => {
    const res = await all((u) => u.get("/api/auth/me"));
    res.forEach((r, i) => { expect(r, 200, users[i].label); assert(r.body.user?.id === users[i].id, `${users[i].label} sees ${r.body.user?.id}`); });
    const cookies = users.map((u) => u.cookies.get("tg_session"));
    assert(cookies.every(Boolean) && new Set(cookies).size === N, "session cookies missing or shared");
  });
  await step("5 members finish onboarding at the same time", async () => {
    const res = await all((u) => u.post("/api/onboarding", {
      city: "Bamberg", countryCode: "DE", languages: ["de", "en"], gender: "unspecified", bio: `Smoke test member ${u.i + 1}`,
      interests: ["gaming", "football", "music"], goals: ["find_friends", "join_communities"],
    }));
    res.forEach((r, i) => expect(r, 200, users[i].label));
  });
  await step("each member opens their own profile", async () => {
    const res = await all((u) => u.get("/api/profile/me"));
    res.forEach((r, i) => expect(r, 200, users[i].label));
  });

  console.log("\nPosts, likes, comments");
  await step("5 members post at the same time", async () => {
    const res = await all((u) => u.post("/api/posts", { type: "text", body: `Smoke test ${run}: hello from member ${u.i + 1}. Anyone up for football?`, categoryId: "football" }));
    res.forEach((r, i) => { expect(r, 200, users[i].label); posts[users[i].label] = r.body.id; });
  });
  await step("every member sees the other four posts in Nearby", async () => {
    const res = await all((u) => u.get("/api/feed?tab=nearby"));
    res.forEach((r, i) => {
      expect(r, 200, users[i].label);
      const ids = new Set((r.body.items ?? []).map((p) => p.id));
      const missing = users.filter((o) => o !== users[i] && !ids.has(posts[o.label])).map((o) => o.label);
      assert(!missing.length, `${users[i].label} misses posts of ${missing.join(", ")}`);
    });
  });
  await step("20 likes and 5 comments at the same time; counts consistent", async () => {
    const likes = users.flatMap((u) => users.filter((o) => o !== u).map((o) => () => u.post(`/api/posts/${posts[o.label]}/like`)));
    const comments = users.map((u, i) => () => u.post(`/api/posts/${posts[users[(i + 1) % N].label]}/comments`, { body: `Nice one, from member ${i + 1}` }));
    const res = await Promise.all([...likes, ...comments].map((f) => f()));
    const bad = res.filter((r) => r.status !== 200);
    assert(!bad.length, `${bad.length} failed: ${bad.map((r) => r.status).join(",")}`);
    const check = await all((u) => u.get(`/api/posts/${posts[u.label]}`));
    check.forEach((r, i) => {
      const post = r.body.post ?? r.body;
      assert(post.counts?.likes === N - 1 && post.counts?.comments === 1, `${users[i].label}'s post: ${JSON.stringify(post.counts)}`);
    });
    return "each post: 4 likes, 1 comment";
  });
  await step("race: the same like sent 5 times at once counts once", async () => {
    const [a, b] = users;
    const res = await Promise.all(Array.from({ length: 5 }, () => a.post(`/api/posts/${posts[b.label]}/like`)));
    assert(res.every((r) => r && r.status < 500), `statuses ${res.map((r) => r?.status).join(",")}`);
    const p = await b.get(`/api/posts/${posts[b.label]}`);
    const post = p.body.post ?? p.body;
    assert(post.counts.likes === N - 1, `likes now ${post.counts.likes}`);
    return `statuses ${[...new Set(res.map((r) => r.status))].join("/")}, still ${post.counts.likes} likes`;
  });
  await step("likes and comments reach the author as notifications", async () => {
    const res = await all((u) => u.get("/api/notifications"));
    res.forEach((r, i) => {
      expect(r, 200, users[i].label);
      const types = (r.body.items ?? []).map((n) => n.type);
      assert(types.includes("like") && types.includes("comment"), `${users[i].label}: ${[...new Set(types)].join(",")}`);
    });
  });

  console.log("\nFriends and messages");
  await step("5 friend requests sent at the same time (ring), plus a duplicate race", async () => {
    const ring = users.map((u, i) => () => u.post("/api/friends/requests", { targetId: users[(i + 1) % N].id, source: "search" }));
    const dup = [0, 1, 2].map(() => () => users[0].post("/api/friends/requests", { targetId: users[2].id, source: "search" }));
    const res = await Promise.all([...ring, ...dup].map((f) => f()));
    res.slice(0, N).forEach((r, i) => expect(r, 200, `ring ${users[i].label}`));
    const dupStatuses = res.slice(N).map((r) => r.status);
    assert(dupStatuses.every((s) => s < 500), `duplicate statuses ${dupStatuses}`);
    const inbox = await users[2].get("/api/friends/requests");
    const fromU1 = (inbox.body.incoming ?? []).filter((x) => [x.user?.id, x.from?.id, x.userId, x.fromId].includes(users[0].id));
    assert(fromU1.length <= 1, `${fromU1.length} pending requests u1→u3`);
    return `duplicate race statuses ${dupStatuses.join("/")}, ${fromU1.length} request kept`;
  });
  await step("5 members accept at the same time", async () => {
    const res = await all(async (u, i) => {
      const prev = users[(i - 1 + N) % N];
      const inbox = await u.get("/api/friends/requests");
      const req = (inbox.body.incoming ?? []).find((x) => [x.user?.id, x.from?.id, x.userId, x.fromId].includes(prev.id));
      assert(req, `${u.label}: no request from ${prev.label}`);
      return u.patch(`/api/friends/requests/${req.id}`, { action: "accept" });
    });
    res.forEach((r, i) => expect(r, 200, users[i].label));
  });
  await step("race: all 5 friend pairs open their chat at once, both sides twice (20 requests) → one chat per pair", async () => {
    const calls = users.flatMap((u, i) => {
      const v = users[(i + 1) % N];
      return [[i, u, v], [i, v, u], [i, u, v], [i, v, u]];
    });
    const res = await Promise.all(calls.map(([, from, to]) => from.post("/api/conversations", { type: "direct", userId: to.id })));
    const bad = res.filter((r) => r.status !== 200);
    assert(!bad.length, `statuses ${res.map((r) => r.status).join(",")}`);
    for (let i = 0; i < N; i++) {
      const ids = new Set(res.filter((_, k) => calls[k][0] === i).map((r) => r.body.id));
      assert(ids.size === 1, `pair ${users[i].label}–${users[(i + 1) % N].label}: ${ids.size} chats`);
    }
    return "20× 200, 5 chats";
  });
  await step("5 direct messages sent at the same time and delivered", async () => {
    const convs = await all((u, i) => u.post("/api/conversations", { type: "direct", userId: users[(i + 1) % N].id }));
    convs.forEach((r, i) => expect(r, 200, users[i].label));
    users.forEach((u, i) => { u.dm = convs[i].body.id; });
    const sent = await all((u, i) => u.post(`/api/conversations/${u.dm}/messages`, { body: `Hi ${users[(i + 1) % N].label}, smoke ${run}` }));
    sent.forEach((r, i) => expect(r, 200, users[i].label));
    const got = await all((u, i) => u.get(`/api/conversations/${users[(i - 1 + N) % N].dm}/messages`));
    got.forEach((r, i) => {
      expect(r, 200, users[i].label);
      assert((r.body.items ?? []).some((m) => m.body === `Hi ${users[i].label}, smoke ${run}`), `${users[i].label} did not get the message`);
    });
  });
  if (LOCAL) await step("database: exactly one chat per pair, each with exactly its two members", async () => {
    const rows = await withSmokeDb((sql) => sql`
      select c.direct_key, count(distinct c.id)::int as chats, count(m.user_id)::int as members,
             bool_and(m.user_id = any(${users.map((u) => u.id)}::uuid[])) as only_pair
        from public.conversations c join public.conversation_members m on m.conversation_id = c.id
       where c.kind = 'direct' and c.direct_key like any(${users.map((u) => `%${u.id}%`)})
       group by c.direct_key`);
    assert(rows.length === N, `${rows.length} direct chats, expected ${N}`);
    for (const r of rows) assert(r.chats === 1 && r.members === 2 && r.only_pair, JSON.stringify(r));
    return `${rows.length} chats × 2 members`;
  });
  await step("an outsider can't read someone else's chat", async () => {
    const r = await users[3].get(`/api/conversations/${users[0].dm}/messages`); // u1 ↔ u2
    assert(r.status === 403 || r.status === 404, `u4 got ${r.status}`);
  });

  console.log("\nPlans (server-side)");
  await step("every member is on FREE; a member can't give themselves PREMIUM", async () => {
    const forged = await users[0].patch("/api/profile/me", { plan: "premium", role: "admin" });
    const me = await all((u) => u.get("/api/auth/me"));
    me.forEach((r, i) => assert((r.body.user?.plan ?? "free") === "free", `${users[i].label} plan ${r.body.user?.plan}`));
    const b = await users[0].get("/api/billing");
    expect(b, 200, "billing");
    assert(!(b.body.subscriptions ?? []).some((s) => s.status === "active"), "an active subscription appeared");
    assert((me[0].body.user?.role ?? "member") !== "admin", "role changed");
    return `forged PATCH → ${forged.status}`;
  });
  await step("FREE post quota is enforced by the server (2 a week)", async () => {
    const second = await users[0].post("/api/posts", { type: "text", body: `Second smoke post ${run}` });
    expect(second, 200, "second post");
    const third = await users[0].post("/api/posts", { type: "text", body: `Third smoke post ${run}` });
    expect(third, 402, "third post");
  });
  await step("checkout answers without unlocking anything", async () => {
    const r = await users[1].post("/api/billing/checkout", { plan: "premium", interval: "month" });
    assert(r.status < 500, `checkout ${r.status}`);
    const me = await users[1].get("/api/auth/me");
    assert((me.body.user?.plan ?? "free") === "free", "plan changed by starting checkout");
    const url = typeof r.body?.url === "string" ? new URL(r.body.url).host : null;
    return `HTTP ${r.status}${url ? `, redirect to ${url}` : ` (${JSON.stringify(r.body?.error?.message ?? r.body).slice(0, 80)})`}`;
  });

  console.log("\nPrivacy");
  await step("no member received another member's e-mail address or password", async () => {
    for (const u of users) for (const o of users) {
      if (o === u) continue;
      const hit = u.seen.find((t) => t.includes(o.email) || t.includes(o.password));
      assert(!hit, `${u.label} received ${o.label}'s e-mail/password`);
    }
    return `${users.reduce((n, u) => n + u.seen.length, 0)} responses checked`;
  });

  console.log("\nLoad");
  await step("burst: 100 feed requests at once (20 per member)", async () => {
    const res = await all((u) => Promise.all(Array.from({ length: 20 }, () => u.get("/api/feed?tab=nearby"))));
    const flat = res.flat();
    const statuses = {};
    for (const r of flat) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    assert(!flat.some((r) => r.status >= 500), `5xx: ${JSON.stringify(statuses)}`);
    const ms = flat.map((r) => r.ms).sort((a, b) => a - b);
    return `statuses ${JSON.stringify(statuses)}, p50 ${ms[50]} ms, p95 ${ms[95]} ms, max ${ms.at(-1)} ms`;
  });

  if (LOCAL) {
    console.log("\nRestart");
    await step("server restarted: accounts, posts and messages are still there", async () => {
      await stopNext();
      await startNext();
      await verifyPersisted();
    });
  } else if (KEEP) {
    fs.writeFileSync(KEEP, JSON.stringify({ base: BASE, run, users: users.map((u) => ({ email: u.email, password: u.password, nickname: u.nickname, id: u.id, dm: u.dm })), posts }, null, 2));
    report.notes.push(`accounts kept for a restart check: ${KEEP} (holds throw-away passwords; delete it after --resume)`);
    console.log(`\nAccounts kept. Restart the service on Render, then run with --resume ${KEEP}`);
    return;
  }
  await cleanup();
}

async function verifyPersisted() {
  const fresh = users.map((u) => Object.assign(new Member(u.i), { email: u.email, password: u.password, nickname: u.nickname, id: u.id, dm: u.dm }));
  const logins = await Promise.all(fresh.map((u) => u.post("/api/auth/login", { email: u.email, password: u.password })));
  logins.forEach((r, i) => expect(r, 200, `login ${fresh[i].label}`));
  const p = await Promise.all(fresh.map((u, i) => u.get(`/api/posts/${posts[`u${i + 1}`]}`)));
  p.forEach((r, i) => { expect(r, 200, `post of ${fresh[i].label}`); assert(((r.body.post ?? r.body).counts?.likes) === N - 1, "likes lost"); });
  const m = await Promise.all(fresh.map((u, i) => u.get(`/api/conversations/${fresh[(i - 1 + N) % N].dm}/messages`)));
  m.forEach((r, i) => { expect(r, 200, `messages of ${fresh[i].label}`); assert((r.body.items ?? []).length >= 1, "messages lost"); });
  users = fresh;
}

async function resume() {
  const state = JSON.parse(fs.readFileSync(RESUME, "utf8"));
  assert(state.base === BASE, `state file is for ${state.base}`);
  Object.assign(posts, state.posts);
  users = state.users.map((s, i) => Object.assign(new Member(i), s));
  console.log("Restart check");
  await step("after the restart: 5 logins, posts, likes and messages are still there", verifyPersisted);
  await cleanup();
  fs.rmSync(RESUME, { force: true });
}

async function cleanup() {
  console.log("\nCleanup");
  await step("5 members delete their accounts at the same time", async () => {
    const res = await all((u) => u.post("/api/account/delete", { password: u.password, confirm: "DELETE" }));
    res.forEach((r, i) => expect(r, 200, users[i].label));
    const after = await all((u) => u.get("/api/auth/me"));
    after.forEach((r, i) => assert(r.status === 401 || !r.body?.user, `${users[i].label} session still valid (${r.status})`));
  });
  if (LOCAL) await step("database: no row in any table still points to a deleted member; no empty chats", async () => {
    const ids = users.map((u) => u.id);
    return withSmokeDb(async (sql) => {
      // Every uuid column of every table in the public schema, so nothing is missed.
      const cols = await sql`
        select c.table_name, c.column_name from information_schema.columns c
          join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
         where c.table_schema = 'public' and c.data_type = 'uuid'`;
      const left = [];
      for (const { table_name, column_name } of cols) {
        const [{ n }] = await sql`select count(*)::int as n from ${sql("public." + table_name)} where ${sql(column_name)} = any(${ids}::uuid[])`;
        if (n) left.push(`${table_name}.${column_name}: ${n}`);
      }
      const [{ empty }] = await sql`select count(*)::int as empty from public.conversations c where not exists (select 1 from public.conversation_members m where m.conversation_id = c.id)`;
      const [{ keys }] = await sql`select count(*)::int as keys from public.conversations where direct_key like any(${ids.map((id) => `%${id}%`)})`;
      assert(!left.length, `left behind: ${left.join(", ")}`);
      assert(empty === 0 && keys === 0, `${empty} empty chats, ${keys} chats of deleted members`);
      return `${cols.length} uuid columns checked, 0 references`;
    });
  });
}

/** Admin connection to the throw-away together_smoke database (local mode only). */
async function withSmokeDb(fn) {
  const { adminDatabaseUrl } = await import("../scripts/lib/env.mjs");
  const { default: postgres } = await import("postgres");
  const sql = postgres(adminDatabaseUrl(process.env, "together_smoke"), { max: 1, onnotice: () => {} });
  try { return await fn(sql); } finally { await sql.end(); }
}

function summarise() {
  const byStatus = {};
  for (const r of report.requests) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const ms = report.requests.map((r) => r.ms).sort((a, b) => a - b);
  const pick = (q) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))];
  const slow = {};
  for (const r of report.requests) { const k = `${r.method} ${r.path}`; slow[k] = Math.max(slow[k] ?? 0, r.ms); }
  report.summary = {
    passed: results.pass, failed: results.fail, requests: report.requests.length, byStatus,
    serverErrors5xx: report.requests.filter((r) => r.status >= 500).length,
    latencyMs: ms.length ? { p50: pick(0.5), p95: pick(0.95), max: ms.at(-1) } : null,
    slowest: Object.entries(slow).sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
  report.finished = new Date().toISOString();
  console.log(`\n${results.pass} passed, ${results.fail} failed · ${report.requests.length} requests · statuses ${JSON.stringify(byStatus)} · p50 ${report.summary.latencyMs?.p50} ms, p95 ${report.summary.latencyMs?.p95} ms`);
  if (report.serverErrors?.length) console.log(`server log lines with errors: ${report.serverErrors.length}`);
  const dir = path.join(process.cwd(), "data", "logs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `five-user-smoke-${report.started.replace(/[:.]/g, "-")}.json`);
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
  // Accounts that signed up but weren't deleted (a failure half-way): try once more, so nothing is left behind.
  if (!KEEP && users.some((u) => u.id && u.cookies.size) && !report.workflows.some((w) => w.name.startsWith("5 members delete") && w.ok)) {
    await Promise.allSettled(users.filter((u) => u.cookies.size).map((u) => u.post("/api/account/delete", { password: u.password, confirm: "DELETE" })));
    report.notes.push("cleanup retried after a failure");
  }
  await stopNext();
  summarise();
  if (db?.stop) await db.stop().catch(() => {});
  process.exit(results.fail ? 1 : 0);
}
