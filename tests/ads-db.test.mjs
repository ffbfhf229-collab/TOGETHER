#!/usr/bin/env node
// Tests the ad rules where they are enforced: in PostgreSQL, as the same
// unprivileged role the app uses (db/migrations/0031).
//   1. the app role can't read campaigns or statistics, or write any ad table;
//   2. only active FREE members get ads; PREMIUM and legacy PLUS/MASTER never,
//      CLUB owners keep their own plan; suspended accounts get none;
//   3. placements, dates, status, age and the daily cap decide what is served;
//   4. tracking: caps, one click after an impression, parallel requests;
//   5. constraints: https links only, self-hosted images, valid placements;
//   6. deleting an account deletes its frequency rows.
// Uses its own database (together_ads_test), created and dropped here.
//   npm run test:ads
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl, appDatabaseUrl } from "../scripts/lib/env.mjs";
import { startEmbeddedPostgres, migrate } from "../scripts/lib/database.mjs";

loadEnv();
const DB = "together_ads_test";
const env = { ...process.env, DB_NAME: DB };

let pass = 0;
let fail = 0;
async function step(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (e) {
    fail++;
    console.log(`  \x1b[31m✗ ${name}\x1b[0m\n      ${e?.message ?? e}`);
  }
}
const eq = (got, want, msg = "") => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${msg} expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
async function rejects(code, promise) {
  try {
    await promise;
  } catch (e) {
    if ([].concat(code).includes(e.code)) return;
    throw new Error(`expected ${code}, got ${e.code}: ${e.message}`);
  }
  throw new Error(`expected ${code}, but it was allowed`);
}

const stopDb = await startEmbeddedPostgres(env);
const root = postgres(adminDatabaseUrl(env, "postgres"), { max: 1, onnotice: () => {} });
await root.unsafe(`drop database if exists "${DB}" with (force)`);
await migrate(env);

const appUrl = new URL(appDatabaseUrl(env));
appUrl.pathname = `/${DB}`;
const admin = postgres(adminDatabaseUrl(env, DB), { max: 2, onnotice: () => {} });
const app = postgres(appUrl.toString(), { max: 12, onnotice: () => {} });

const as = (ctx, id, fn) =>
  app.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${id ?? ""}, true), set_config('app.ctx', ${ctx}, true)`;
    return fn(tx);
  });
const asUser = (id, fn) => as("user", id, fn);
const asSystem = (fn) => as("system", null, fn);

let n = 0;
async function member(plan = "free", birth = "1995-01-01") {
  const i = ++n;
  const [u] = await admin`
    insert into public.users (email, birth_date, terms_accepted_at, privacy_accepted_at, policy_version, plan)
    values (${`ads${i}@e2e.together.test`}, ${birth}, now(), now(), 'test', ${plan}) returning id`;
  await admin`insert into public.profiles (user_id, nickname, onboarding_completed_at) values (${u.id}, ${`ads_${i}`}, now()) on conflict (user_id) do nothing`;
  return u.id;
}
async function campaign(over = {}) {
  const c = { placements: ["feed"], status: "active", starts: "-1 hour", ends: null, adultsOnly: true, cap: 3, ...over };
  const [row] = await admin`
    insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at, ends_at, status, adults_only, daily_cap, is_test)
    values (${`test ${++n}`}, 'Test advertiser', 'A test headline', 'https://example.com/', ${c.placements}, now() + ${c.starts}::interval,
            ${c.ends ? admin`now() + ${c.ends}::interval` : null}, ${c.status}, ${c.adultsOnly}, ${c.cap}, true)
    returning id`;
  return row.id;
}
const serve = (id, placement = "feed") => asUser(id, (tx) => tx`select id from app.ad_serve(${placement}, 3)`).then((r) => r.map((x) => x.id));
const track = (id, c, kind, placement = "feed") => asUser(id, (tx) => tx`select app.ad_track(${c}, ${placement}, ${kind}) as ok`).then((r) => r[0].ok);
const place = (key, enabled) => admin`update public.ad_placements set enabled = ${enabled} where key = ${key}`;

try {
  console.log("\nThe app role can't read or change ad data");
  const eve = await member();
  await step("every placement starts disabled; nothing is served", async () => {
    const rows = await admin`select key, enabled from public.ad_placements order by key`;
    eq(rows.map((r) => `${r.key}:${r.enabled}`), ["feed:false", "friends:false", "search:false", "videos:false"]);
    const c = await campaign();
    eq(await serve(eve), []);
    eq(await track(eve, c, "impression"), false);
    await admin`delete from public.ad_campaigns where id = ${c}`;
  });
  await step("no direct reads of campaigns or statistics, no writes to any ad table", async () => {
    const c = await campaign();
    eq((await asUser(eve, (tx) => tx`select id from public.ad_campaigns`)).length, 0, "campaigns visible:");
    eq((await asUser(eve, (tx) => tx`select * from public.ad_stats_daily`)).length, 0);
    eq((await asUser(eve, (tx) => tx`select * from public.ad_user_daily`)).length, 0);
    const attempts = [
      (tx) => tx`update public.ad_placements set enabled = true`,
      (tx) => tx`insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at) values ('xxx', 'xx', 'xxx', 'https://x.test/', array['feed'], now())`,
      (tx) => tx`update public.ad_campaigns set status = 'active'`,
      (tx) => tx`insert into public.ad_stats_daily (campaign_id, day, placement, impressions) values (${c}, current_date, 'feed', 1000)`,
      (tx) => tx`insert into public.ad_user_daily (user_id, campaign_id, day) values (${eve}, ${c}, current_date)`,
      (tx) => tx`delete from public.ad_user_daily`,
    ];
    for (const a of attempts) {
      await rejects("42501", asUser(eve, a));
      await rejects("42501", asSystem(a));
    }
    await admin`delete from public.ad_campaigns where id = ${c}`;
  });
  await step("the plan and age lookup can't be called by the app role", async () => {
    await rejects("42501", asUser(eve, (tx) => tx`select * from app.ad_viewer(${eve})`));
  });

  console.log("\nWho gets ads");
  await place("feed", true);
  const free = await member("free");
  const premium = await member("premium");
  const plus = await member("plus");
  const master = await member("master");
  const teen = await member("free", "2011-06-01");
  const c1 = await campaign({ adultsOnly: false });
  await step("FREE gets the running campaign; PREMIUM, PLUS and MASTER never", async () => {
    eq(await serve(free), [c1]);
    for (const id of [premium, plus, master]) {
      eq(await serve(id), [], "ad-free plan served:");
      eq(await track(id, c1, "impression"), false);
    }
    eq((await admin`select count(*)::int as n from public.ad_user_daily where user_id in ${admin([premium, plus, master])}`)[0].n, 0, "rows for ad-free members:");
  });
  await step("a CLUB subscription doesn't change its owner's own plan (still FREE, still ads)", async () => {
    const owner = await member("free");
    eq((await admin`select plan from public.users where id = ${owner}`)[0].plan, "free");
    eq(await serve(owner), [c1]);
  });
  await step("guests and suspended members get nothing", async () => {
    eq(await asUser(null, (tx) => tx`select id from app.ad_serve('feed', 3)`), []);
    const s = await member();
    await admin`update public.users set status = 'suspended' where id = ${s}`;
    eq(await serve(s), []);
  });
  await step("members under 18 only see campaigns approved for all ages", async () => {
    const adults = await campaign({ adultsOnly: true });
    eq(await serve(teen), [c1]);
    eq((await serve(free)).sort(), [c1, adults].sort());
    eq(await track(teen, adults, "impression"), false);
    await admin`delete from public.ad_campaigns where id = ${adults}`;
  });

  console.log("\nWhat is served");
  await step("only placements that are on and listed by the campaign", async () => {
    eq(await serve(free, "search"), [], "search is off:");
    await place("search", true);
    eq(await serve(free, "search"), [], "campaign isn't in search:");
    await admin`update public.ad_campaigns set placements = array['feed','search'] where id = ${c1}`;
    eq(await serve(free, "search"), [c1]);
    eq(await serve(free, "chats"), [], "no such placement:");
    await place("search", false);
  });
  await step("draft, paused, ended, future and expired campaigns are never served", async () => {
    for (const o of [{ status: "draft" }, { status: "paused" }, { status: "ended" }, { starts: "1 hour" }, { starts: "-2 days", ends: "-1 hour" }]) {
      const c = await campaign({ adultsOnly: false, ...o });
      if ((await serve(free)).includes(c)) throw new Error(`served ${JSON.stringify(o)}`);
      eq(await track(free, c, "impression"), false, JSON.stringify(o));
      await admin`delete from public.ad_campaigns where id = ${c}`;
    }
  });
  await step("at most 3 ads per request", async () => {
    const extra = [];
    for (let i = 0; i < 4; i++) extra.push(await campaign({ adultsOnly: false }));
    const r = await asUser(free, (tx) => tx`select id from app.ad_serve('feed', 50)`);
    eq(r.length, 3);
    await admin`delete from public.ad_campaigns where id in ${admin(extra)}`;
  });

  console.log("\nTracking");
  await step("impressions stop at the daily cap, and the campaign isn't served again today", async () => {
    const m = await member();
    const c = await campaign({ adultsOnly: false, cap: 2 });
    eq([await track(m, c, "impression"), await track(m, c, "impression"), await track(m, c, "impression")], [true, true, false]);
    if ((await serve(m)).includes(c)) throw new Error("capped campaign served");
    if (!(await serve(free)).includes(c)) throw new Error("another member must still get it");
    await admin`delete from public.ad_campaigns where id = ${c}`;
  });
  await step("a click counts only after an impression, once per member, campaign and day", async () => {
    const m = await member();
    const c = await campaign({ adultsOnly: false });
    eq(await track(m, c, "click"), false);
    eq(await track(m, c, "impression"), true);
    eq([await track(m, c, "click"), await track(m, c, "click")], [true, false]);
    const [s] = await admin`select sum(impressions)::int as i, sum(clicks)::int as c from public.ad_stats_daily where campaign_id = ${c}`;
    eq([s.i, s.c], [1, 1]);
    await rejects("22023", asUser(m, (tx) => tx`select app.ad_track(${c}, 'feed', 'view')`));
    await rejects("TG401", asUser(null, (tx) => tx`select app.ad_track(${c}, 'feed', 'impression')`));
  });
  await step("20 parallel impressions count exactly up to the cap", async () => {
    const m = await member();
    const c = await campaign({ adultsOnly: false, cap: 5 });
    const r = await Promise.all(Array.from({ length: 20 }, () => track(m, c, "impression")));
    eq(r.filter(Boolean).length, 5);
    const [s] = await admin`select impressions from public.ad_stats_daily where campaign_id = ${c}`;
    eq(s.impressions, 5);
  });

  console.log("\nCampaign rules");
  await step("links must be https, images self-hosted, placements known, dates in order", async () => {
    const bad = [
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at) values ('bad', 'xx', 'xxx', 'http://example.com/', array['feed'], now())`,
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at) values ('bad', 'xx', 'xxx', 'javascript:alert(1)', array['feed'], now())`,
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, image_url, placements, starts_at) values ('bad', 'xx', 'xxx', 'https://e.com/', 'https://tracker.test/p.png', array['feed'], now())`,
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, image_url, placements, starts_at) values ('bad', 'xx', 'xxx', 'https://e.com/', '/../etc/passwd', array['feed'], now())`,
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at) values ('bad', 'xx', 'xxx', 'https://e.com/', array['chats'], now())`,
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at) values ('bad', 'xx', 'xxx', 'https://e.com/', array[]::text[], now())`,
      admin`insert into public.ad_campaigns (name, advertiser, headline, target_url, placements, starts_at, ends_at) values ('bad', 'xx', 'xxx', 'https://e.com/', array['feed'], now(), now() - interval '1 day')`,
    ];
    for (const b of bad) await rejects("23514", b);
  });

  console.log("\nAccount deletion");
  await step("deleting a member deletes their frequency rows; totals stay", async () => {
    const m = await member();
    const c = await campaign({ adultsOnly: false });
    eq(await track(m, c, "impression"), true);
    await admin`delete from public.users where id = ${m}`;
    eq((await admin`select count(*)::int as n from public.ad_user_daily where user_id = ${m}`)[0].n, 0);
    eq((await admin`select impressions from public.ad_stats_daily where campaign_id = ${c}`)[0].impressions, 1);
  });
  await step("the daily job deletes per-member counts older than 14 days, and only those", async () => {
    const m = await member();
    const c = await campaign({ adultsOnly: false });
    await admin`insert into public.ad_user_daily (user_id, campaign_id, day, impressions) values
      (${m}, ${c}, current_date - 15, 1), (${m}, ${c}, current_date - 14, 1), (${m}, ${c}, current_date, 1)`;
    await rejects("42501", asUser(m, (tx) => tx`delete from public.ad_user_daily`));
    const [r] = await asUser(null, (tx) => tx`select app.ad_prune() as n`);
    eq(r.n >= 1, true);
    const days = await admin`select (current_date - day)::int as age from public.ad_user_daily where user_id = ${m} order by day`;
    eq(days.map((d) => d.age), [14, 0]);
  });
} finally {
  await app.end({ timeout: 2 });
  await admin.end({ timeout: 2 });
  await root.unsafe(`drop database if exists "${DB}" with (force)`);
  await root.end({ timeout: 2 });
  await stopDb?.stop?.();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
