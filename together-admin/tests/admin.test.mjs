#!/usr/bin/env node
/**
 * TOGETHER ADMIN tests: auth, users, payments, updates, platform and security.
 *
 *   npm run test:admin            (from 04_APP)   or   npm test   (from together-admin)
 *
 * Runs against a throwaway database (together_admin_test) and a fake
 * Stripe/Render/GitHub server; the real database and real providers are never
 * touched. Stop any running admin dev server first (one per folder).
 * Phase 1: pure helpers. Phase 2: development rules. Phase 3: production rules.
 */
import assert from "node:assert/strict";
import { collectionTests } from "./collections.mjs";
import { verificationTests } from "./verification.mjs";
import { economyTests } from "./economy.mjs";
import { adsTests } from "./ads.mjs";
import {
  Client, STRONG_PASSWORD, TEMP_PASSWORD, STRIPE_KEY, RENDER_KEY, GITHUB_TOKEN, SHA_LIVE, SHA_NEW, SHA_OLD,
  adminEnv, createFakeState, dropDatabase, seed, sessionIdOf, setupDatabase, startAdmin, startFakeProviders, stopAdmin, testKeys,
} from "./harness.mjs";
import * as finance from "../src/server/services/finance.ts";
import * as cryptoLib from "../src/server/crypto.ts";

const PORT = Number(process.env.ADMIN_TEST_PORT || 3197);
const BASE = `http://127.0.0.1:${PORT}`;
const results = { pass: 0, fail: 0, failures: [] };
const responses = []; // every response body, to check that no secret ever leaks
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(name, fn) {
  try {
    await fn();
    results.pass++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.fail++;
    results.failures.push({ name, error: e });
    console.log(`  ✗ ${name}\n      ${String(e?.stack || e).split("\n").slice(0, 4).join("\n      ")}`);
  }
}

function track(client) {
  const orig = client.request.bind(client);
  client.request = async (...args) => {
    const r = await orig(...args);
    responses.push(r.text);
    return r;
  };
  return client;
}
const client = (opts) => track(new Client(BASE, opts));

function expectStatus(r, status, code) {
  assert.equal(r.status, status, `expected HTTP ${status}, got ${r.status}: ${r.text.slice(0, 300)}`);
  if (code) assert.equal(r.data?.error?.code, code, `expected error code ${code}: ${r.text.slice(0, 300)}`);
}

/** A TOTP code the server will accept now (newer than the last one used). */
async function freshCode(sql, secret) {
  for (let i = 0; i < 40; i++) {
    const [o] = await sql`select totp_last_step from owner_admin.owner where id = 1`;
    const last = o?.totp_last_step == null ? null : Number(o.totp_last_step);
    const now = cryptoLib.totpStep();
    for (const s of [now, now + 1]) if (last === null || s > last) return cryptoLib.totpCode(secret, s);
    await sleep(2000);
  }
  throw new Error("no fresh TOTP step");
}

// =================================================================== phase 1
function unitTests() {
  console.log("\nPure helpers");
  return (async () => {
    await step("finance: gross, refunds, fees and net from balance transactions; payouts are not revenue", () => {
      const t = finance.summarizeBalanceTransactions([
        { type: "charge", amount: 5000, fee: 175, net: 4825, currency: "EUR", created: 1 },
        { type: "refund", amount: -1000, fee: 0, net: -1000, currency: "eur", created: 2 },
        { type: "payout", amount: -3000, fee: 0, net: -3000, currency: "eur", created: 3 },
        { type: "charge", amount: 700, fee: 30, net: 670, currency: "usd", created: 4 },
      ]);
      assert.deepEqual(t.eur, { gross: 5000, refunds: 1000, fees: 175, net: 3825, disputes: 0, count: 1 });
      assert.equal(t.usd.gross, 700);
    });
    await step("finance: a pending or uncaptured charge is never counted as successful", () => {
      const c = finance.summarizeCharges([
        { status: "succeeded", amount: 5000, amount_refunded: 0, currency: "eur", refunded: false },
        { status: "pending", amount: 3000, amount_refunded: 0, currency: "eur", refunded: false },
        { status: "succeeded", captured: false, amount: 1500, amount_refunded: 0, currency: "eur", refunded: false },
        { status: "failed", amount: 2000, amount_refunded: 0, currency: "eur", refunded: false },
      ]).eur;
      assert.equal(c.succeeded, 5000);
      assert.equal(c.succeededCount, 1);
      assert.equal(c.pending, 4500);
      assert.equal(c.pendingCount, 2);
      assert.equal(c.failedCount, 1);
    });
    await step("finance: webhook records keep pending apart and count refunds", () => {
      const l = finance.summarizeLocalPayments([
        { status: "paid", amount_cents: 999, currency: "eur" },
        { status: "refunded", amount_cents: 999, currency: "eur" },
        { status: "pending", amount_cents: 500, currency: "eur" },
        { status: "failed", amount_cents: 400, currency: "eur" },
      ]).eur;
      assert.deepEqual(l, { gross: 1998, refunds: 999, net: 999, paidCount: 2, pending: 500, pendingCount: 1, failed: 400, failedCount: 1 });
    });
    await step("finance: main currency, buckets and subscription counts", () => {
      assert.equal(finance.mainCurrency({}), "eur");
      assert.equal(finance.mainCurrency({ usd: { gross: 10 }, eur: { gross: 10 } }), "eur");
      assert.equal(finance.mainCurrency({ usd: { gross: 20 }, eur: { gross: 10 } }), "usd");
      assert.equal(finance.bucketKey(Date.UTC(2026, 0, 31, 23, 30), "day", "Europe/Berlin"), "2026-02-01");
      const series = finance.sumByBucket([{ at: Date.UTC(2026, 1, 1, 12), amount: 5, currency: "eur" }], "eur", "day", "UTC", ["2026-01-31", "2026-02-01"]);
      assert.deepEqual(series, [{ key: "2026-01-31", amount: 0 }, { key: "2026-02-01", amount: 5 }]);
      const s = finance.subscriptionCounts([{ status: "active", cancel_at_period_end: true }, { status: "past_due", cancel_at_period_end: false }]);
      assert.equal(s.active, 1);
      assert.equal(s.cancelingAtPeriodEnd, 1);
      assert.equal(s.pastDue, 1);
    });
    await step("crypto: scrypt hashes verify, never contain the password, and reject wrong input", async () => {
      const h = await cryptoLib.hashPassword(TEMP_PASSWORD);
      assert.ok(cryptoLib.isPasswordHash(h));
      assert.ok(!h.includes(TEMP_PASSWORD));
      assert.equal(await cryptoLib.verifyPassword(TEMP_PASSWORD, h), true);
      assert.equal(await cryptoLib.verifyPassword("666667", h), false);
      assert.equal(await cryptoLib.verifyPassword(TEMP_PASSWORD, TEMP_PASSWORD), false, "a plaintext value is never accepted as a hash");
      assert.equal(await cryptoLib.verifyPassword("", h), false);
    });
    await step("crypto: production password rules refuse the temporary password", () => {
      assert.ok(cryptoLib.passwordProblems(TEMP_PASSWORD).length > 0);
      assert.ok(cryptoLib.passwordProblems("Together-Admin-2026!").length > 0, "common words are refused");
      assert.deepEqual(cryptoLib.passwordProblems(STRONG_PASSWORD), []);
    });
    await step("crypto: TOTP matches RFC 6238 and refuses replays", () => {
      const secret = cryptoLib.base32Encode(Buffer.from("12345678901234567890"));
      assert.equal(secret, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
      assert.equal(cryptoLib.totpCode(secret, 1), "287082"); // T = 59 s
      const at = 1_111_111_109_000; // RFC vector 081804 (8 digits 07081804)
      const code = cryptoLib.totpCode(secret, cryptoLib.totpStep(at));
      assert.equal(code, "081804");
      const used = cryptoLib.verifyTotp(secret, code, null, at);
      assert.equal(used, cryptoLib.totpStep(at));
      assert.equal(cryptoLib.verifyTotp(secret, code, used, at), null, "the same code can't be used twice");
      assert.equal(cryptoLib.verifyTotp(secret, "12345", null, at), null);
    });
    await step("crypto: secrets are encrypted with authentication", () => {
      const key = Buffer.alloc(32, 7);
      const box = cryptoLib.encryptSecret("JBSWY3DPEHPK3PXP", key);
      assert.ok(!box.includes("JBSWY3DPEHPK3PXP"));
      assert.equal(cryptoLib.decryptSecret(box, key), "JBSWY3DPEHPK3PXP");
      assert.throws(() => cryptoLib.decryptSecret(box, Buffer.alloc(32, 8)));
      const tampered = box.slice(0, -2) + (box.endsWith("A") ? "BB" : "AA");
      assert.throws(() => cryptoLib.decryptSecret(tampered, key));
    });
  })();
}

// =================================================================== phase 2
async function developmentTests(sql, fake, users) {
  const owner = client({ ip: "198.51.100.10" });
  let totpSecret = null;

  console.log("\nSign-in");
  await step("without a session every API is refused and pages go to /login", async () => {
    const anon = client({ ip: "198.51.100.20" });
    for (const p of ["/api/overview", "/api/users", "/api/payments", "/api/security", "/api/auth/session", "/api/deploys", "/api/health", "/api/notifications", "/api/moderation?view=reports"]) {
      expectStatus(await anon.get(p), 401, "unauthorized");
    }
    const page = await anon.get("/users");
    assert.ok([302, 307, 308].includes(page.status), `page status ${page.status}`);
    assert.match(page.headers.get("location") || "", /\/login$/);
  });

  await step("the login page renders and never contains the password", async () => {
    const r = await client({ ip: "198.51.100.21" }).get("/login");
    expectStatus(r, 200);
    assert.ok(!r.text.includes(TEMP_PASSWORD));
    assert.match(r.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
    assert.equal(r.headers.get("x-frame-options"), "DENY");
  });

  await step("a wrong password is refused without revealing anything", async () => {
    const c = client({ ip: "198.51.100.22" });
    const r = await c.post("/api/auth/login", { password: "not-the-password" });
    expectStatus(r, 401);
    assert.ok(!r.text.includes(TEMP_PASSWORD));
    assert.ok(!/scrypt\$/.test(r.text));
    assert.equal(c.sessionToken(), null, "no session cookie");
  });

  await step("login validates input and needs a same-origin request", async () => {
    expectStatus(await client({ ip: "198.51.100.23" }).post("/api/auth/login", {}), 400, "invalid");
    expectStatus(await client({ ip: "198.51.100.23", origin: null }).post("/api/auth/login", { password: TEMP_PASSWORD }), 403);
    expectStatus(await client({ ip: "198.51.100.23", origin: "https://evil.example" }).post("/api/auth/login", { password: TEMP_PASSWORD }), 403);
  });

  await step("the right password signs in with a strict, HttpOnly session cookie", async () => {
    const r = await owner.login();
    expectStatus(r, 200);
    assert.equal(r.data.next, "done");
    const cookie = r.setCookies.find((c) => c.startsWith("tga_session="));
    assert.ok(cookie, "session cookie set");
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.doesNotMatch(cookie, /Max-Age|Expires/i, "a browser-session cookie: a new browser session needs the password again");
    assert.ok(owner.csrf, "CSRF token issued");
  });

  await step("the session reports the temporary-password warning, and only a hash is stored", async () => {
    const r = await owner.get("/api/auth/session");
    expectStatus(r, 200);
    assert.equal(r.data.stage, "active");
    assert.equal(r.data.production, false);
    assert.ok(r.data.warnings.some((w) => w.code === "temporary_password"));
    const [o] = await sql`select password_hash, (select count(*)::int from owner_admin.owner) as owners from owner_admin.owner`;
    assert.ok(o.password_hash.startsWith("scrypt$"));
    assert.ok(!o.password_hash.includes(TEMP_PASSWORD));
    assert.equal(o.owners, 1);
  });

  await step("a second owner row is impossible", async () => {
    await assert.rejects(sql`insert into owner_admin.owner (id, password_hash) values (2, 'x')`);
  });

  await step("signing in again replaces the earlier session", async () => {
    const c = client({ ip: "198.51.100.24" });
    expectStatus(await c.login(), 200);
    const first = c.sessionToken();
    expectStatus(await c.login(), 200);
    assert.notEqual(c.sessionToken(), first);
    const old = client({ ip: "198.51.100.24" });
    old.cookies.set("tga_session", first);
    expectStatus(await old.get("/api/auth/session"), 401);
    const [s] = await sql`select revoked_reason from owner_admin.sessions where id = ${sessionIdOf(first)}`;
    assert.equal(s.revoked_reason, "replaced_by_login");
  });

  await step("logout closes the session on the server", async () => {
    const c = client({ ip: "198.51.100.25" });
    expectStatus(await c.login(), 200);
    const token = c.sessionToken();
    expectStatus(await c.post("/api/auth/logout", {}), 200);
    assert.equal(c.sessionToken(), null, "cookie cleared");
    const replay = client({ ip: "198.51.100.25" });
    replay.cookies.set("tga_session", token);
    expectStatus(await replay.get("/api/auth/session"), 401);
  });

  await step("expired, idle and copied sessions are refused", async () => {
    const a = client({ ip: "198.51.100.26" });
    expectStatus(await a.login(), 200);
    await sql`update owner_admin.sessions set expires_at = now() - interval '1 second' where id = ${sessionIdOf(a.sessionToken())}`;
    expectStatus(await a.get("/api/auth/session"), 401);

    const b = client({ ip: "198.51.100.26" });
    expectStatus(await b.login(), 200);
    await sql`update owner_admin.sessions set last_seen_at = now() - interval '2 hours' where id = ${sessionIdOf(b.sessionToken())}`;
    expectStatus(await b.get("/api/auth/session"), 401);
    const [idle] = await sql`select revoked_reason from owner_admin.sessions where id = ${sessionIdOf(b.sessionToken())}`;
    assert.equal(idle.revoked_reason, "idle_timeout");

    const c = client({ ip: "198.51.100.26" });
    expectStatus(await c.login(), 200);
    const thief = client({ ip: "203.0.113.99", ua: "other-browser/2.0" });
    thief.cookies.set("tga_session", c.sessionToken());
    expectStatus(await thief.get("/api/overview"), 401);
    const [copied] = await sql`select revoked_reason from owner_admin.sessions where id = ${sessionIdOf(c.sessionToken())}`;
    assert.equal(copied.revoked_reason, "client_changed");
  });

  await step("brute force: 5 failures lock the address, even for the right password", async () => {
    const atk = client({ ip: "203.0.113.50" });
    for (let i = 1; i <= 4; i++) {
      const r = await atk.post("/api/auth/login", { password: `guess-${i}` });
      expectStatus(r, 401);
      assert.equal(r.data.error.attemptsLeft, 5 - i);
    }
    const fifth = await atk.post("/api/auth/login", { password: "guess-5" });
    expectStatus(fifth, 429, "locked");
    assert.ok(Number(fifth.headers.get("retry-after")) > 0);
    expectStatus(await atk.post("/api/auth/login", { password: TEMP_PASSWORD }), 429, "locked");
    expectStatus(await client({ ip: "203.0.113.51" }).login(), 200);
    const events = await sql`select kind, count(*)::int as n from owner_admin.auth_events where ip = '203.0.113.50' group by kind`;
    const n = Object.fromEntries(events.map((e) => [e.kind, e.n]));
    assert.equal(n.login_failure, 5);
    assert.equal(n.lockout, 1);
    assert.ok(n.login_blocked >= 1);
  });

  console.log("\nRequest protection");
  await step("writes need the session's CSRF token", async () => {
    const body = { registrationsOpen: false, reason: "csrf test" };
    expectStatus(await owner.patch("/api/platform", body, { csrf: false }), 403, "csrf");
    expectStatus(await owner.patch("/api/platform", body, { headers: { "x-csrf-token": "forged" } }), 403, "csrf");
    const other = client({ ip: "198.51.100.27" });
    expectStatus(await other.login(), 200);
    expectStatus(await owner.patch("/api/platform", body, { headers: { "x-csrf-token": other.csrf } }), 403, "csrf");
  });

  await step("cross-site writes are refused even with a valid session", async () => {
    const evil = client({ ip: "198.51.100.10", origin: "https://evil.example" });
    evil.cookies = owner.cookies;
    evil.csrf = owner.csrf;
    expectStatus(await evil.patch("/api/platform", { registrationsOpen: false, reason: "origin test" }), 403);
    expectStatus(await owner.patch("/api/platform", { registrationsOpen: false, reason: "origin test" }, { headers: { "sec-fetch-site": "cross-site" } }), 403);
    const [s] = await sql`select registrations_open from public.platform_settings where id = 1`;
    assert.equal(s.registrations_open, true, "nothing changed");
  });

  await step("member accounts, forged cookies and client-side roles never get in", async () => {
    // Make carol a main-app admin the way the main app's CLI does (its trigger refuses anything else).
    await sql.begin(async (t) => {
      await t`select set_config('app.ctx', 'cli', true)`;
      await t`update public.users set role = 'admin' where id = ${users.carol}`;
    });
    const forged = client({ ip: "198.51.100.28" });
    forged.cookies.set("tga_session", "A".repeat(43));
    forged.cookies.set("together_session", "member-session");
    for (const p of ["/api/overview", "/api/users"]) {
      expectStatus(await forged.get(p, { headers: { "x-admin-role": "owner", "x-user-role": "admin", authorization: "Bearer admin" } }), 401);
    }
    expectStatus(await forged.post("/api/auth/login", { password: "wrong", role: "owner", isAdmin: true }), 401);
    for (const p of ["/api/auth/register", "/api/admins", "/api/settings/admins", "/api/auth/invite"]) {
      const r = await owner.post(p, { email: "x@example.test" });
      assert.ok([404, 405].includes(r.status), `${p} → ${r.status}`);
    }
  });

  await step("input is validated on the server", async () => {
    expectStatus(await owner.get("/api/users?status=superuser"), 400, "invalid");
    expectStatus(await owner.get("/api/users/not-a-uuid"), 400);
    expectStatus(await owner.patch("/api/platform", { reason: "nothing" }), 400, "invalid");
    expectStatus(await owner.patch("/api/platform", { registrationsOpen: "no", reason: "typed" }), 400, "invalid");
  });

  console.log("\nUsers and moderation");
  await collectionTests({ step, sql, owner, client, users, expectStatus });
  await verificationTests({ step, sql, owner, client, users, expectStatus });

  console.log("\nCoins, Shop, Quests and Feedback");
  await economyTests({ step, sql, owner, client, users, expectStatus });

  console.log("\nAds");
  await adsTests({ step, sql, owner, client, expectStatus });
  await step("users can be listed, searched and opened", async () => {
    const all = await owner.get("/api/users");
    expectStatus(all, 200);
    assert.equal(all.data.total, 3);
    const found = await owner.get("/api/users?q=alice");
    assert.equal(found.data.users.length, 1);
    assert.equal(found.data.users[0].username, "alice_test");
    const recent = await owner.get("/api/users?joined=7d");
    assert.equal(recent.data.total, 1);
    const profile = await owner.get(`/api/users/${users.alice}`);
    expectStatus(profile, 200);
    assert.equal(profile.data.user.email, "alice@example.test");
    assert.ok(Array.isArray(profile.data.payments));
    expectStatus(await owner.get("/api/users/00000000-0000-4000-8000-000000000000"), 404);
  });

  await step("every moderation action needs a reason", async () => {
    expectStatus(await owner.post(`/api/users/${users.bob}/actions`, { action: "ban" }), 400, "invalid");
    expectStatus(await owner.post(`/api/users/${users.bob}/actions`, { action: "ban", reason: "x" }), 400, "invalid");
    expectStatus(await owner.post(`/api/users/${users.bob}/actions`, { action: "delete", reason: "remove" }), 400, "invalid");
  });

  await step("warn, suspend, ban, unban and note update the member and are recorded", async () => {
    const path = `/api/users/${users.bob}/actions`;
    expectStatus(await owner.post(path, { action: "warn", reason: "Spam in chat", message: "Please stop posting links." }), 200);
    const s = await owner.post(path, { action: "suspend", reason: "Repeated spam", days: 7 });
    expectStatus(s, 200);
    assert.equal(s.data.status, "suspended");
    assert.ok(new Date(s.data.suspendedUntil).getTime() > Date.now() + 6 * 86400_000);
    const b = await owner.post(path, { action: "ban", reason: "Ban evasion" });
    expectStatus(b, 200);
    assert.equal(b.data.status, "banned");
    expectStatus(await owner.post(path, { action: "ban", reason: "Again" }), 409);
    expectStatus(await owner.post(path, { action: "suspend", reason: "Downgrade", days: 1 }), 409);
    const u = await owner.post(path, { action: "unban", reason: "Appeal accepted" });
    expectStatus(u, 200);
    assert.equal(u.data.status, "active");
    expectStatus(await owner.post(path, { action: "note", reason: "Talked to the member by e-mail." }), 200);
    const [row] = await sql`select status, suspended_until from public.users where id = ${users.bob}`;
    assert.equal(row.status, "active");
    const kinds = await sql`select kind from owner_admin.moderation_actions where user_id = ${users.bob} order by created_at`;
    assert.equal(kinds.length, 5);
    const audit = await sql`select action, reason from owner_admin.audit_log where target_id = ${users.bob} order by id`;
    assert.deepEqual(audit.map((a) => a.action), ["user.warn", "user.suspend", "user.ban", "user.unban", "user.note"]);
    assert.ok(audit.every((a) => a.reason && a.reason.length >= 3));
    const [warning] = await sql`select count(*)::int as n from public.safety_actions where user_id = ${users.bob} and kind = 'warning'`;
    assert.equal(warning.n, 1);
  });

  await step("moderation history appears in the moderation views", async () => {
    const r = await owner.get("/api/moderation?view=history");
    expectStatus(r, 200);
    assert.ok(r.text.includes("bob_test"));
    expectStatus(await owner.get("/api/moderation?view=bans"), 200);
    expectStatus(await owner.get("/api/moderation?view=appeals&appealStatus=all"), 200);
  });

  await step("moderation records and the audit log can't be changed or deleted", async () => {
    await assert.rejects(sql`delete from owner_admin.moderation_actions`);
    await assert.rejects(sql`update owner_admin.moderation_actions set reason = 'edited'`);
    await assert.rejects(sql`truncate owner_admin.moderation_actions`);
    await assert.rejects(sql`update owner_admin.audit_log set reason = 'edited'`);
    await assert.rejects(sql`delete from owner_admin.audit_log`);
    await assert.rejects(sql`truncate owner_admin.audit_log`);
    await assert.rejects(sql`delete from owner_admin.auth_events`);
  });


  await step("report decisions enforce CSRF, require reasons, close related reports and preserve audit evidence", async () => {
    const [r] = await sql`insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details) values (${users.alice}, 'user', ${users.bob}, ${users.bob}, 'spam', 'V4 review fixture') returning id`;
    const [related] = await sql`insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason) values (${users.alice}, 'user', ${users.bob}, ${users.bob}, 'spam') returning id`;
    const path = '/api/moderation/reports/' + r.id;
    expectStatus(await owner.post(path, { action: 'resolve', reason: 'Reviewed evidence' }, { csrf: false }), 403);
    expectStatus(await owner.post(path, { action: 'resolve', reason: 'x' }), 400);
    expectStatus(await owner.post(path, { action: 'ban', reason: 'Wrong action' }), 400);
    const queue = await owner.get('/api/moderation?view=reports&q=V4');
    expectStatus(queue, 200); assert.ok(queue.data.reports.some(x => x.id === r.id));
    expectStatus(await owner.post(path, { action: 'review', reason: 'Reviewing member evidence' }), 200);
    expectStatus(await owner.post(path, { action: 'resolve', reason: 'Account reviewed and handled' }), 200);
    const rows = await sql`select status from public.reports where id in (${r.id}, ${related.id})`;
    assert.ok(rows.every(x => x.status === 'resolved'));
    expectStatus(await owner.post(path, { action: 'dismiss', reason: 'Late duplicate decision' }), 409);
    const [record] = await sql`select count(*)::int as n from owner_admin.audit_log where target_id = ${r.id} and action = 'report.resolve'`;
    assert.equal(record.n, 1);
    await sql`delete from public.reports where id in (${r.id}, ${related.id})`;
  });
  await step("notification center contains derived counts and analytics explain real cohorts", async () => {
    await sql`insert into public.job_runs (name, last_status) values ('v4-inbox-regression', 'failed')`;
    const r = await owner.get('/api/notifications'); expectStatus(r, 200);
    assert.ok(r.data.items.every(x => x.count > 0 && x.href.startsWith('/')));
    assert.ok(r.data.items.find(x => x.key === 'jobs')?.count >= 1);
    await sql`update public.job_runs set last_status = 'ok' where name = 'v4-inbox-regression'`;
    const recovered = await owner.get('/api/notifications'); expectStatus(recovered, 200);
    assert.equal(recovered.data.items.find(x => x.key === 'jobs')?.count ?? 0, r.data.items.find(x => x.key === 'jobs').count - 1);
    await sql`delete from public.job_runs where name = 'v4-inbox-regression'`;
    const a = await owner.get('/api/analytics?range=30d'); expectStatus(a, 200);
    assert.ok(Array.isArray(a.data.series.communityJoins));
    assert.ok(a.data.cohort.subscribed <= a.data.cohort.members);
    assert.equal(a.data.totals.communities, a.data.series.communities.reduce((n,x) => n+x.value, 0));
  });
  console.log("\nPayments");
  await step("Stripe totals keep gross, refunds, fees, pending and the balance apart", async () => {
    const r = await owner.get("/api/payments?range=30d&refresh=1");
    expectStatus(r, 200);
    const s = r.data.summary;
    assert.equal(s.source, "stripe");
    assert.equal(s.mode, "test");
    assert.equal(s.totals.gross, 5000);
    assert.equal(s.totals.refunds, 1000);
    assert.equal(s.totals.fees, 175);
    assert.equal(s.totals.net, 3825);
    assert.equal(s.totals.successfulCount, 1);
    assert.equal(s.totals.pendingCount, 2);
    assert.equal(s.totals.pendingAmount, 4500);
    assert.equal(s.totals.failedCount, 1);
    assert.deepEqual(s.balance.available, [{ amount: 1234, currency: "eur" }]);
    assert.deepEqual(s.balance.pending, [{ amount: 4825, currency: "eur" }]);
    assert.equal(r.data.finance.payouts?.[0]?.amount ?? 2000, 2000);
  });

  await step("pending charges are never shown as succeeded", async () => {
    const r = await owner.get("/api/payments?range=30d");
    const byId = Object.fromEntries(r.data.transactions.items.map((t) => [t.id, t]));
    assert.equal(byId.ch_ok.status, "succeeded");
    assert.equal(byId.ch_ok.username, "alice_test", "linked to the member by Stripe customer");
    assert.equal(byId.ch_pending.status, "pending");
    assert.equal(byId.ch_uncaptured.status, "pending");
    assert.equal(byId.ch_failed.status, "failed");
    const ok = await owner.get("/api/payments?range=30d&status=succeeded");
    assert.deepEqual(ok.data.transactions.items.map((t) => t.id), ["ch_ok"]);
  });

  await step("subscriptions and the overview read real numbers only", async () => {
    const subs = await owner.get("/api/subscriptions?refresh=1");
    expectStatus(subs, 200);
    assert.ok(subs.text.includes("sub_1"));
    const o = await owner.get("/api/overview?range=7d");
    expectStatus(o, 200);
    assert.equal(o.data.range.key, "7d");
    assert.equal(o.data.users.total, 3);
    expectStatus(await owner.get("/api/overview?range=custom&from=2026-12-01&to=2026-12-05"), 200);
    expectStatus(await owner.get("/api/overview?range=yesterday"), 400, "invalid");
    expectStatus(await owner.get("/api/analytics?range=30d"), 200);
  });

  await step("when Stripe fails the pages fall back to webhook records and say so", async () => {
    fake.stripeDown = true;
    try {
      const r = await owner.get("/api/payments?range=30d&refresh=1");
      expectStatus(r, 200);
      assert.equal(r.data.summary.source, "webhook_records");
      assert.ok(r.data.summary.stripeError);
      assert.equal(r.data.summary.balance, null, "no invented balance");
    } finally {
      fake.stripeDown = false;
    }
  });

  await step("Stripe is only read, never written", async () => {
    const writes = fake.requests.filter((q) => q.provider === "stripe" && q.method !== "GET");
    assert.deepEqual(writes, []);
    assert.ok(fake.requests.some((q) => q.provider === "stripe"), "Stripe was called");
  });

  console.log("\nUpdates and releases");
  let releaseId;
  await step("releases are validated, created and edited as drafts", async () => {
    expectStatus(await owner.post("/api/releases", { version: "v1", title: "Bad" }), 400, "invalid");
    const r = await owner.post("/api/releases", { version: "1.4.0", title: "Spring update", notes: ["Faster chat", "New planet view"] });
    expectStatus(r, 200);
    releaseId = r.data.id;
    expectStatus(await owner.post("/api/releases", { version: "1.4.0", title: "Duplicate" }), 409, "duplicate");
    expectStatus(await owner.patch(`/api/releases/${releaseId}`, { title: "Spring update (final)" }), 200);
    const list = await owner.get("/api/releases");
    assert.ok(list.data.items.some((x) => x.version === "1.4.0" && x.status === "draft" && x.title === "Spring update (final)"));
  });

  await step("publishing needs the version typed back, then it is final", async () => {
    expectStatus(await owner.post(`/api/releases/${releaseId}/publish`, { confirm: "1.4.1", reason: "Ship it" }), 400, "confirm_mismatch");
    expectStatus(await owner.post(`/api/releases/${releaseId}/publish`, { confirm: "1.4.0" }), 400, "invalid");
    const r = await owner.post(`/api/releases/${releaseId}/publish`, { confirm: "1.4.0", announce: true, level: "success", reason: "Ship it" });
    expectStatus(r, 200);
    assert.ok(r.data.announcementId);
    expectStatus(await owner.post(`/api/releases/${releaseId}/publish`, { confirm: "1.4.0", reason: "Again" }), 409);
    expectStatus(await owner.patch(`/api/releases/${releaseId}`, { title: "Changed later" }), 409);
  });

  await step("announcements: draft, publish, archive; never deleted", async () => {
    expectStatus(await owner.post("/api/announcements", { title: "Hi" }), 400, "invalid");
    const a = await owner.post("/api/announcements", { title: "Planned maintenance", body: "Saturday 02:00", level: "warning" });
    expectStatus(a, 200);
    const id = a.data.id;
    expectStatus(await owner.post(`/api/announcements/${id}`, { action: "publish" }), 400, "invalid");
    expectStatus(await owner.post(`/api/announcements/${id}`, { action: "publish", reason: "Tell members" }), 200);
    expectStatus(await owner.post(`/api/announcements/${id}`, { action: "publish", reason: "Twice" }), 409);
    expectStatus(await owner.post(`/api/announcements/${id}`, { action: "archive", reason: "Done" }), 200);
    expectStatus(await owner.post(`/api/announcements/${id}`, { action: "unpublish", reason: "Late" }), 409, "archived");
    const [row] = await sql`select archived_at from public.announcements where id = ${id}`;
    assert.ok(row?.archived_at, "the row is kept and marked archived");
  });

  console.log("\nPlatform control");
  await step("maintenance mode and registrations change with a reason and are logged", async () => {
    expectStatus(await owner.patch("/api/platform", { maintenanceMode: true, maintenanceMessage: "Back at 3 am", reason: "Database upgrade" }), 200);
    let [s] = await sql`select maintenance_mode, maintenance_message from public.platform_settings where id = 1`;
    assert.equal(s.maintenance_mode, true);
    assert.equal(s.maintenance_message, "Back at 3 am");
    expectStatus(await owner.patch("/api/platform", { maintenanceMode: true, reason: "Again" }), 409, "unchanged");
    expectStatus(await owner.patch("/api/platform", { maintenanceMode: false, reason: "Upgrade done" }), 200);
    expectStatus(await owner.patch("/api/platform", { registrationsOpen: false, reason: "Spam wave" }), 200);
    expectStatus(await owner.patch("/api/platform", { registrationsOpen: true, reason: "Spam wave over" }), 200);
    expectStatus(await owner.patch("/api/platform", { registrationsOpen: true, reason: "x", admin: true }), 400, "invalid");
    [s] = await sql`select maintenance_mode, registrations_open from public.platform_settings where id = 1`;
    assert.equal(s.maintenance_mode, false);
    assert.equal(s.registrations_open, true);
    const [n] = await sql`select count(*)::int as n from owner_admin.audit_log where action = 'platform.settings_update'`;
    assert.equal(n.n, 4);
  });

  await step("feature flags switch with a reason; unknown flags are refused", async () => {
    expectStatus(await owner.patch("/api/platform/flags/planet", { enabled: false }), 400, "invalid");
    expectStatus(await owner.patch("/api/platform/flags/planet", { enabled: false, reason: "Map bug" }), 200);
    const [f] = await sql`select enabled from public.feature_flags where key = 'planet'`;
    assert.equal(f.enabled, false);
    expectStatus(await owner.patch("/api/platform/flags/planet", { enabled: true, reason: "Fixed" }), 200);
    expectStatus(await owner.patch("/api/platform/flags/does_not_exist", { enabled: true, reason: "Try" }), 404);
    expectStatus(await owner.patch("/api/platform/flags/Bad-Key", { enabled: true, reason: "Try" }), 400);
    const p = await owner.get("/api/platform");
    expectStatus(p, 200);
    assert.ok(p.data.flags.some((x) => x.key === "planet" && x.enabled === true));
  });

  console.log("\nDeploys");
  await step("deploy status comes from Render and GitHub", async () => {
    const r = await owner.get("/api/deploys");
    expectStatus(r, 200);
    const t = r.text;
    assert.ok(t.includes("dep-live0000000001") && t.includes("dep-old00000000001"));
    assert.ok(t.includes("npm test"), "failed CI steps are shown");
    assert.ok(!t.includes(RENDER_KEY) && !t.includes(GITHUB_TOKEN));
  });

  const deployBody = { commit: SHA_NEW, confirm: "DEPLOY", password: TEMP_PASSWORD, reason: "Ship 1.4.0" };
  await step("a deploy needs DEPLOY typed, the password, a known commit and nothing extra", async () => {
    expectStatus(await owner.post("/api/deploys", { ...deployBody, confirm: "deploy" }), 400, "confirm_mismatch");
    expectStatus(await owner.post("/api/deploys", { ...deployBody, password: "wrong-password" }), 401, "step_up_failed");
    expectStatus(await owner.post("/api/deploys", { ...deployBody, commit: "ffffffffffffffffffffffffffffffffffffffff" }), 400, "unknown_commit");
    expectStatus(await owner.post("/api/deploys", { ...deployBody, script: "rm -rf /" }), 400, "invalid");
    expectStatus(await owner.post("/api/deploys", { ...deployBody, commit: "main; curl evil" }), 400, "invalid");
    const posts = fake.requests.filter((q) => q.provider === "render" && q.method === "POST");
    assert.equal(posts.length, 0, "Render was not asked to deploy");
  });

  await step("an accepted deploy is reported as running, not live", async () => {
    const r = await owner.post("/api/deploys", deployBody);
    expectStatus(r, 200);
    assert.equal(r.data.state, "running");
    assert.equal(r.data.status, "created");
    const [d] = await sql`select status, commit_sha, kind from owner_admin.deployments order by requested_at desc limit 1`;
    assert.equal(d.status, "created");
    assert.equal(d.commit_sha, SHA_NEW);
    expectStatus(await owner.post("/api/deploys", deployBody), 409, "deploy_running");
    const audit = await sql`select metadata::text as m from owner_admin.audit_log where action = 'deploy.requested'`;
    assert.equal(audit.length, 1);
    assert.ok(!audit[0].m.includes(TEMP_PASSWORD), "the password is never logged");
  });

  await step("the history follows Render's status once Render reports it", async () => {
    const [newest, live] = fake.render.deploys;
    newest.status = "live";
    newest.finishedAt = new Date().toISOString();
    live.status = "deactivated";
    const r = await owner.get("/api/deploys");
    expectStatus(r, 200);
    const [d] = await sql`select status, finished_at from owner_admin.deployments where provider_deploy_id = ${newest.id}`;
    assert.equal(d.status, "live");
  });

  await step("a provider failure is recorded as failed, never as success", async () => {
    fake.renderFailNext = true;
    const r = await owner.post("/api/deploys", { ...deployBody, commit: SHA_LIVE, reason: "Retry" });
    expectStatus(r, 502, "provider_error");
    const [d] = await sql`select status, error from owner_admin.deployments order by requested_at desc limit 1`;
    assert.equal(d.status, "request_failed");
    assert.ok(d.error);
  });

  await step("rollback only to an earlier successful deploy, with ROLLBACK typed", async () => {
    const body = { deployId: "dep-old00000000001", confirm: "ROLLBACK", password: TEMP_PASSWORD, reason: "Bad release" };
    expectStatus(await owner.post("/api/deploys/rollback", { ...body, confirm: "rollback" }), 400, "confirm_mismatch");
    expectStatus(await owner.post("/api/deploys/rollback", { ...body, deployId: "dep-bad00000000001" }), 400, "not_rollback_target");
    expectStatus(await owner.post("/api/deploys/rollback", { ...body, deployId: "../../etc" }), 400, "invalid");
    const r = await owner.post("/api/deploys/rollback", body);
    expectStatus(r, 200);
    assert.equal(r.data.state, "running");
    const call = fake.requests.find((q) => q.provider === "render" && q.path.endsWith("/rollback"));
    assert.equal(JSON.parse(call.body).deployId, "dep-old00000000001");
    const created = fake.render.deploys[0];
    assert.equal(created.commit.id, SHA_OLD);
  });

  console.log("\nSecurity and audit");
  await step("the audit chain is intact and the security overview is complete", async () => {
    const r = await owner.get("/api/security");
    expectStatus(r, 200);
    assert.equal(r.data.summary.chain.intact, true);
    assert.ok(r.data.summary.chain.checked >= 15);
    assert.equal(r.data.summary.posture.twoFactor, false);
    assert.equal(r.data.summary.posture.temporaryPassword, true);
    const [v] = await sql`select first_broken from owner_admin.verify_audit_chain()`;
    assert.equal(v.first_broken, null);
  });

  await step("logins, events and audit entries can be searched", async () => {
    const logins = await owner.get("/api/security?view=logins");
    expectStatus(logins, 200);
    assert.ok(logins.data.list.items.length > 0);
    const audit = await owner.get("/api/security?view=audit&q=user.ban");
    expectStatus(audit, 200);
    assert.ok(audit.data.list.items.some((x) => x.action === "user.ban"));
    expectStatus(await owner.get("/api/security?view=events&kind=lockout"), 200);
    expectStatus(await owner.get("/api/security?view=nope"), 400, "invalid");
  });

  await step("no secret ever appears in an API response", async () => {
    const secrets = [STRIPE_KEY, RENDER_KEY, GITHUB_TOKEN, process.env.DB_SUPERUSER_PASSWORD, process.env.DB_APP_PASSWORD].filter((s) => s && s.length >= 8);
    const [o] = await sql`select password_hash from owner_admin.owner`;
    secrets.push(o.password_hash);
    for (const text of responses) for (const s of secrets) assert.ok(!text.includes(s), "a secret leaked into a response");
  });

  await step("other sessions can be ended; the current one only by signing out", async () => {
    const other = client({ ip: "198.51.100.29" });
    expectStatus(await other.login(), 200);
    const otherId = sessionIdOf(other.sessionToken());
    const mine = sessionIdOf(owner.sessionToken());
    expectStatus(await owner.post("/api/security/sessions", { scope: "one", id: mine, reason: "Test" }), 400, "current_session");
    expectStatus(await owner.post("/api/security/sessions", { scope: "one", id: otherId }), 400, "invalid");
    const r = await owner.post("/api/security/sessions", { scope: "one", id: otherId, reason: "Unknown device" });
    expectStatus(r, 200);
    expectStatus(await other.get("/api/auth/session"), 401);
    const all = await owner.post("/api/security/sessions", { scope: "others", reason: "Clean up" });
    expectStatus(all, 200);
    expectStatus(await owner.get("/api/auth/session"), 200, undefined);
  });

  console.log("\nOwner settings and 2FA");
  await step("password change enforces the production rules and ends other sessions", async () => {
    const other = client({ ip: "198.51.100.30" });
    expectStatus(await other.login(), 200);
    const pw = (next, current = TEMP_PASSWORD, confirm = next) => owner.post("/api/settings/password", { current, next, confirm });
    expectStatus(await pw("short"), 400, "invalid");
    expectStatus(await pw("Together-Admin-2026!"), 400, "invalid");
    expectStatus(await pw(STRONG_PASSWORD, TEMP_PASSWORD, STRONG_PASSWORD + "x"), 400, "invalid");
    expectStatus(await pw(STRONG_PASSWORD, "wrong-current"), 401, "step_up_failed");
    const r = await pw(STRONG_PASSWORD);
    expectStatus(r, 200);
    assert.ok(r.data.otherSessionsEnded >= 1);
    expectStatus(await other.get("/api/auth/session"), 401);
    expectStatus(await owner.get("/api/auth/session"), 200);
    expectStatus(await client({ ip: "198.51.100.31" }).post("/api/auth/login", { password: TEMP_PASSWORD }), 401);
    const s = await owner.get("/api/auth/session");
    assert.ok(!s.data.warnings.some((w) => w.code === "temporary_password"));
  });

  await step("2FA setup needs the password and a valid code; the secret is stored encrypted", async () => {
    expectStatus(await owner.post("/api/settings/2fa", { password: TEMP_PASSWORD }), 401, "step_up_failed");
    const r = await owner.post("/api/settings/2fa", { password: STRONG_PASSWORD });
    expectStatus(r, 200);
    totpSecret = r.data.secret;
    assert.match(totpSecret, /^[A-Z2-7]{32}$/);
    assert.ok(String(r.data.uri ?? r.data.otpauth ?? r.text).includes("otpauth://totp/"));
    expectStatus(await owner.post("/api/settings/2fa/confirm", { code: "000000" }), 400, "invalid_code");
    expectStatus(await owner.post("/api/settings/2fa/confirm", { code: await freshCode(sql, totpSecret) }), 200);
    const [o] = await sql`select totp_secret, totp_enabled_at, totp_pending from owner_admin.owner`;
    assert.ok(o.totp_enabled_at);
    assert.equal(o.totp_pending, null);
    assert.ok(!o.totp_secret.includes(totpSecret), "stored encrypted");
  });

  await step("with 2FA the password alone gives no access", async () => {
    const c = client({ ip: "198.51.100.32" });
    const r = await c.login(STRONG_PASSWORD);
    expectStatus(r, 200);
    assert.equal(r.data.next, "mfa");
    expectStatus(await c.get("/api/overview"), 401);
    expectStatus(await c.get("/api/auth/session"), 401);
    expectStatus(await c.post("/api/auth/mfa", { code: "123456" }), 401, "invalid_code");
    const code = await freshCode(sql, totpSecret);
    const ok = await c.post("/api/auth/mfa", { code });
    expectStatus(ok, 200);
    assert.equal(ok.data.next, "done");
    await c.refreshCsrf();
    expectStatus(await c.get("/api/overview"), 200);
    const replay = client({ ip: "198.51.100.33" });
    expectStatus(await replay.login(STRONG_PASSWORD), 200);
    expectStatus(await replay.post("/api/auth/mfa", { code }), 401, "invalid_code");
  });

  return { totpSecret };
}

// =================================================================== phase 3
async function productionTests(sql, base, totpSecret) {
  const ADMIN_URL = "https://admin.together.test";
  const allowed = "198.51.100.40";
  const c = (opts = {}) => track(new Client(base, { ip: allowed, origin: ADMIN_URL, ...opts }));

  console.log("\nProduction rules");
  await step("only allowed addresses reach the admin", async () => {
    const r = await c({ ip: "203.0.113.77" }).get("/api/auth/session");
    expectStatus(r, 403, "ip_denied");
    expectStatus(await c({ ip: "203.0.113.77" }).post("/api/auth/login", { password: STRONG_PASSWORD }), 403, "ip_denied");
  });

  await step("the Origin must be the configured https address", async () => {
    expectStatus(await c({ origin: base }).post("/api/auth/login", { password: STRONG_PASSWORD }), 403);
  });

  await step("the temporary password is refused in production", async () => {
    const [{ password_hash: saved }] = await sql`select password_hash from owner_admin.owner`;
    await sql`update owner_admin.owner set password_hash = ${await cryptoLib.hashPassword(TEMP_PASSWORD)}`;
    try {
      const x = c();
      const r = await x.post("/api/auth/login", { password: TEMP_PASSWORD });
      expectStatus(r, 403, "weak_password");
      assert.equal(x.sessionToken(), null);
      assert.ok(!r.text.includes(TEMP_PASSWORD));
    } finally {
      await sql`update owner_admin.owner set password_hash = ${saved}`;
    }
  });

  await step("2FA is required in production", async () => {
    const [{ totp_enabled_at: saved }] = await sql`select totp_enabled_at from owner_admin.owner`;
    await sql`update owner_admin.owner set totp_enabled_at = null`;
    try {
      expectStatus(await c().post("/api/auth/login", { password: STRONG_PASSWORD }), 403, "mfa_setup_required");
    } finally {
      await sql`update owner_admin.owner set totp_enabled_at = ${saved}`;
    }
  });

  let signedIn = null;
  await step("password + code sign in with a __Host- Secure cookie", async () => {
    const x = c();
    const r = await x.post("/api/auth/login", { password: STRONG_PASSWORD });
    expectStatus(r, 200);
    assert.equal(r.data.next, "mfa");
    const cookie = r.setCookies.find((s) => s.startsWith("__Host-tga_session="));
    assert.ok(cookie, "__Host- cookie");
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\//i);
    expectStatus(await x.post("/api/auth/mfa", { code: await freshCode(sql, totpSecret) }), 200);
    const s = await x.refreshCsrf();
    expectStatus(s, 200);
    assert.equal(s.data.production, true);
    signedIn = x;
    expectStatus(await x.post("/api/settings/2fa/disable", { password: STRONG_PASSWORD, code: "123456" }), 403, "required_in_production");
    const sec = await x.get("/api/security");
    assert.equal(sec.data.summary.posture.productionRules, true);
    assert.equal(sec.data.summary.posture.httpsOnly, true);
    assert.equal(sec.data.summary.posture.ipAllowList, true);
    assert.equal(sec.data.summary.chain.intact, true);
  });

  await step("one session is throttled after its per-minute limit", async () => {
    assert.ok(signedIn, "needs the signed-in session from the previous step");
    const owner = signedIn;
    let limited = null;
    for (let i = 0; i < 60 && !limited; i++) {
      const r = await owner.get("/api/platform");
      if (r.status === 429) limited = r;
      else expectStatus(r, 200);
    }
    assert.ok(limited, "a 429 arrives within 60 requests (limit 40)");
    expectStatus(limited, 429, "rate_limited");
    assert.match(limited.headers.get("retry-after") || "", /^\d+$/);
  });

  await step("https mode sends HSTS and upgrade-insecure-requests", async () => {
    const r = await c().get("/login");
    expectStatus(r, 200);
    assert.match(r.headers.get("strict-transport-security") || "", /max-age=\d+/);
    assert.match(r.headers.get("content-security-policy") || "", /upgrade-insecure-requests/);
  });
}

// =================================================================== main
let server = null;
let fakeServer = null;
let sql = null;
let db = null;
try {
  await unitTests();

  console.log("\nPreparing: throwaway database, fake providers, admin server …");
  const setup = await setupDatabase();
  ({ sql, db } = setup);
  const users = await seed(sql);
  const fake = createFakeState();
  fakeServer = await startFakeProviders(fake);
  const keys = testKeys();

  server = await startAdmin({ port: PORT, env: await adminEnv({ port: PORT, dbUrl: setup.url, fakeBase: fakeServer.base, keys }) });
  const { totpSecret } = await developmentTests(sql, fake, users);
  await stopAdmin(server);
  server = null;

  if (totpSecret) {
    const env = await adminEnv({
      port: PORT, dbUrl: setup.url, fakeBase: fakeServer.base, keys,
      overrides: { ADMIN_URL: "https://admin.together.test", ADMIN_ENFORCE_PRODUCTION_RULES: "true", ADMIN_ALLOWED_IPS: "198.51.100.40, 198.51.100.41", ADMIN_RATE_LIMIT_PER_MINUTE: "40" },
    });
    server = await startAdmin({ port: PORT, env, logName: "admin-test-server-prod.log" });
    await productionTests(sql, BASE, totpSecret);
  } else {
    results.fail++;
    results.failures.push({ name: "production rules", error: new Error("skipped: 2FA setup failed in the development phase") });
  }
} catch (e) {
  results.fail++;
  results.failures.push({ name: "setup", error: e });
  console.error("\nSetup failed:", e?.message || e);
} finally {
  await stopAdmin(server);
  await fakeServer?.close();
  await sql?.end({ timeout: 5 }).catch(() => {});
  if (!process.env.KEEP_ADMIN_TEST_DB) await dropDatabase().catch(() => {});
  if (db && !db.reused) await db.stop();
}

console.log(`\n${results.pass} passed, ${results.fail} failed`);
if (results.fail) {
  for (const f of results.failures) console.log(`  ✗ ${f.name}: ${f.error?.message || f.error}`);
  process.exit(1);
}
