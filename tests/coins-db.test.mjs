#!/usr/bin/env node
// Tests the Coin economy where it is enforced: in PostgreSQL, as the same
// unprivileged role the app uses (db/migrations/0026).
//   1. the app role can't mint coins, edit the ledger, or award itself items;
//   2. purchases: balance, price, plan, stock, ownership, and parallel clicks;
//   3. subscription rewards: once per invoice, capped per period, upgrades,
//      downgrades, refunds, and only from a server context;
//   4. quests: progress from real rows, one claim per period;
//   5. customization only with owned items; erasing an account works.
// Uses its own database (together_coins_test), created and dropped here.
//   npm run test:coins
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl, appDatabaseUrl } from "../scripts/lib/env.mjs";
import { startEmbeddedPostgres, migrate } from "../scripts/lib/database.mjs";

loadEnv();
const DB = "together_coins_test";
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
async function member(plan = "free") {
  const i = ++n;
  const [u] = await admin`
    insert into public.users (email, birth_date, terms_accepted_at, privacy_accepted_at, policy_version, plan)
    values (${`coins${i}@e2e.together.test`}, '1995-01-01', now(), now(), 'test', ${plan}) returning id`;
  await admin`insert into public.profiles (user_id, nickname, onboarding_completed_at) values (${u.id}, ${`coins_${i}`}, now()) on conflict (user_id) do nothing`;
  return u.id;
}
const give = (id, amount) => admin`select app.coin_post(${id}, ${amount}, 'team_adjustment', 'test', null, ${`test:${crypto.randomUUID()}`}, 'test')`;
const balance = async (id) => (await admin`select balance from public.coin_wallets where user_id = ${id}`)[0]?.balance ?? 0;
const ledgerSum = async (id) => Number((await admin`select coalesce(sum(amount), 0) as s from public.coin_transactions where user_id = ${id}`)[0].s);
const item = async (slug) => (await admin`select * from public.shop_items where slug = ${slug}`)[0];
const buy = (id, it, price = it.price_coins) => asUser(id, (tx) => tx`select app.shop_purchase(${it.id}, ${price}) as r`);

try {
  console.log("\nThe app role can't create or change coins");
  const eve = await member();
  await step("no direct writes to wallets, ledger, purchases, claims, rules, items or quests", async () => {
    await give(eve, 5);
    const attempts = [
      (tx) => tx`insert into public.coin_wallets (user_id, balance) values (${eve}, 99999)`,
      (tx) => tx`update public.coin_wallets set balance = 99999 where user_id = ${eve}`,
      (tx) => tx`insert into public.coin_transactions (user_id, amount, balance_after, kind, idempotency_key) values (${eve}, 5, 10, 'quest_reward', 'forged')`,
      (tx) => tx`delete from public.coin_transactions where user_id = ${eve}`,
      (tx) => tx`insert into public.shop_purchases (user_id, item_id, price_paid) select ${eve}, id, 0 from public.shop_items limit 1`,
      (tx) => tx`insert into public.quest_claims (user_id, quest_id, period_key, coins) select ${eve}, id, 'x', 10 from public.quests limit 1`,
      (tx) => tx`update public.shop_items set price_coins = 0`,
      (tx) => tx`update public.quests set reward_coins = 100000`,
      (tx) => tx`update public.coin_reward_rules set coins = 100000, enabled = true`,
      (tx) => tx`insert into public.profile_cosmetics (user_id) values (${eve})`,
    ];
    for (const a of attempts) {
      await rejects("42501", asUser(eve, a));
      await rejects("42501", asSystem(a));
    }
    eq(await balance(eve), 5);
  });
  await step("the posting function itself can't be called", async () => {
    const call = (tx) => tx`select app.coin_post(${eve}, 1000, 'quest_reward', null, null, 'forged-2', '')`;
    await rejects("42501", asUser(eve, call));
    await rejects("42501", asSystem(call));
  });
  await step("a member can't trigger subscription rewards or reversals", async () => {
    await rejects("42501", asUser(eve, (tx) => tx`select app.grant_subscription_coins(${eve}, 'sub_x', 'in_x', 'plus', 'month', now(), now() + interval '30 days')`));
    await rejects("42501", asUser(eve, (tx) => tx`select app.reverse_subscription_coins('in_x')`));
  });
  await step("members see only their own wallet, ledger and purchases", async () => {
    const other = await member();
    const rows = await asUser(other, (tx) => tx`
      select (select count(*)::int from public.coin_wallets) as w, (select count(*)::int from public.coin_transactions) as t, (select count(*)::int from public.shop_purchases) as p`);
    eq(rows[0], { w: 0, t: 0, p: 0 });
  });
  await step("even the owner can't rewrite the ledger", async () => {
    await rejects("42501", admin`update public.coin_transactions set amount = 500 where user_id = ${eve}`);
    await rejects("42501", admin`delete from public.coin_transactions where user_id = ${eve}`);
  });

  console.log("\nPurchases");
  const contour = await item("contour");
  await step("buying takes the price, records the ledger entry and the purchase", async () => {
    const u = await member();
    await give(u, 300);
    const [r] = await buy(u, contour);
    eq(r.r.balance, 300 - contour.price_coins);
    eq(await balance(u), await ledgerSum(u), "wallet and ledger differ:");
    const [t] = await admin`select kind, amount, note from public.coin_transactions where user_id = ${u} order by id desc limit 1`;
    eq({ ...t }, { kind: "purchase", amount: -contour.price_coins, note: "Contour" });
  });
  await step("not enough coins: nothing changes", async () => {
    const u = await member();
    await give(u, contour.price_coins - 1);
    await rejects("TG402", buy(u, contour));
    eq(await balance(u), contour.price_coins - 1);
    eq((await admin`select count(*)::int as n from public.shop_purchases where user_id = ${u}`)[0].n, 0);
  });
  await step("buying twice is refused and charged once", async () => {
    const u = await member();
    await give(u, 1000);
    await buy(u, contour);
    await rejects("TG409", buy(u, contour));
    eq(await balance(u), 1000 - contour.price_coins);
  });
  await step("20 parallel clicks buy exactly one item", async () => {
    const u = await member();
    await give(u, 5000);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => buy(u, contour)));
    eq(results.filter((r) => r.status === "fulfilled").length, 1, "successful purchases:");
    eq(await balance(u), 5000 - contour.price_coins);
  });
  await step("parallel purchases of different items never overdraw", async () => {
    const u = await member();
    const items = await admin`select * from public.shop_items where status = 'active' and plan_required = 'free' and price_coins between 100 and 400`;
    await give(u, 500);
    await Promise.allSettled(items.map((i) => buy(u, i)));
    const b = await balance(u);
    if (b < 0) throw new Error(`balance ${b}`);
    eq(b, await ledgerSum(u), "wallet and ledger differ:");
  });
  await step("a price the member didn't see is refused", async () => {
    const u = await member();
    await give(u, 500);
    await rejects("TG412", buy(u, contour, 1));
    eq(await balance(u), 500);
  });
  await step("plan items need a paid member plan (Premium, or a legacy Plus/Master)", async () => {
    const spectrum = await item("spectrum");
    const drift = await item("northern-drift");
    const [free, premium, plus] = [await member("free"), await member("premium"), await member("plus")];
    for (const u of [free, premium, plus]) await give(u, 5000);
    await rejects("TG403", buy(free, spectrum));
    await rejects("TG403", buy(free, drift));
    await buy(premium, spectrum);
    await buy(premium, drift);
    await buy(plus, drift); // legacy members keep paid-member access
  });
  await step("drafts, retired, ended and not yet started items can't be bought", async () => {
    const u = await member();
    await give(u, 5000);
    const it = await item("marker");
    const states = [
      [{ status: "draft" }, "TG404"], [{ status: "retired" }, "TG410"],
      [{ available_until: new Date(Date.now() - 1000) }, "TG410"], [{ available_from: new Date(Date.now() + 60_000) }, "TG410"],
    ];
    for (const [set, code] of states) {
      await admin`update public.shop_items set ${admin(set)} where id = ${it.id}`;
      await rejects(code, buy(u, it));
      await admin`update public.shop_items set status = 'active', available_from = null, available_until = null where id = ${it.id}`;
    }
    await admin`update public.shop_collections set ends_at = now() - interval '1 minute', starts_at = null where slug = 'first-light'`;
    await rejects("TG410", buy(u, await item("ember")));
    await admin`update public.shop_collections set ends_at = now() + interval '1 day' where slug = 'first-light'`;
    eq(await balance(u), 5000);
  });
  await step("a limited number of copies is never oversold", async () => {
    const it = await item("ribbon");
    // 3 copies left: the earlier "different items" race may already have sold one.
    await admin`update public.shop_items set stock_limit = ${it.sold_count + 3} where id = ${it.id}`;
    const buyers = await Promise.all(Array.from({ length: 8 }, () => member()));
    for (const b of buyers) await give(b, 1000);
    const results = await Promise.allSettled(buyers.map((b) => buy(b, it)));
    eq(results.filter((r) => r.status === "fulfilled").length, 3);
    eq((await item("ribbon")).sold_count, it.sold_count + 3);
    await admin`update public.shop_items set stock_limit = null where id = ${it.id}`;
  });
  await step("suspended accounts can't buy", async () => {
    const u = await member();
    await give(u, 1000);
    await admin`update public.users set status = 'suspended' where id = ${u}`;
    await rejects("TG403", buy(u, contour));
  });

  console.log("\nCoins for paid subscription periods");
  const rule = (plan, interval, coins, enabled = true) =>
    admin`update public.coin_reward_rules set coins = ${coins}, enabled = ${enabled} where plan = ${plan} and interval = ${interval}`;
  const grant = (u, sub, inv, plan, interval, from, to) =>
    asSystem((tx) => tx`select app.grant_subscription_coins(${u}, ${sub}, ${inv}, ${plan}, ${interval}, ${from}, ${to}) as c`).then((r) => r[0].c);
  const day = (d) => new Date(Date.UTC(2026, 0, 1 + d));
  await step("without amounts set by the owner nothing is paid", async () => {
    const u = await member("plus");
    eq(await grant(u, "sub_0", "in_0", "plus", "month", day(0), day(31)), 0);
    eq(await balance(u), 0);
  });
  await rule("plus", "month", 100);
  await rule("master", "month", 300);
  await rule("plus", "year", 1200);
  await step("a paid month pays once, also when the webhook is delivered five times in parallel", async () => {
    const u = await member("plus");
    const got = await Promise.all(Array.from({ length: 5 }, () => grant(u, "sub_1", "in_1", "plus", "month", day(0), day(31))));
    eq(got.sort(), [0, 0, 0, 0, 100]);
    eq(await balance(u), 100);
  });
  await step("a second invoice for the same period pays nothing, the next period pays again", async () => {
    const u = await member("plus");
    eq(await grant(u, "sub_2", "in_2a", "plus", "month", day(0), day(31)), 100);
    eq(await grant(u, "sub_2", "in_2b", "plus", "month", day(0), day(31)), 0);
    eq(await grant(u, "sub_2", "in_2c", "plus", "month", day(31), day(59)), 100);
    eq(await balance(u), 200);
  });
  await step("an upgrade tops up to the new plan, a downgrade pays the smaller amount next time", async () => {
    const u = await member("plus");
    eq(await grant(u, "sub_3", "in_3a", "plus", "month", day(0), day(31)), 100);
    eq(await grant(u, "sub_3", "in_3b", "master", "month", day(10), day(31)), 200, "top-up:");
    eq(await grant(u, "sub_3", "in_3c", "plus", "month", day(31), day(59)), 100, "after downgrade:");
    eq(await balance(u), 400);
  });
  await step("switching to yearly inside a month counts what that month already paid", async () => {
    const u = await member("plus");
    await grant(u, "sub_4", "in_4a", "plus", "month", day(0), day(31));
    eq(await grant(u, "sub_4", "in_4b", "plus", "year", day(10), day(375)), 1100);
  });
  await step("a refund takes the reward back once, and never below zero", async () => {
    const u = await member("plus");
    await grant(u, "sub_5", "in_5", "plus", "month", day(0), day(31));
    const reverse = () => asSystem((tx) => tx`select app.reverse_subscription_coins('in_5') as c`).then((r) => r[0].c);
    await buy(u, await item("marker"));
    eq(await reverse(), 20, "taken back:");
    eq(await reverse(), 0, "second refund event:");
    eq(await balance(u), 0);
    eq((await admin`select count(*)::int as n from public.shop_purchases where user_id = ${u} and refunded_at is null`)[0].n, 1, "kept items:");
    eq(await grant(u, "sub_5", "in_5", "plus", "month", day(0), day(31)), 0, "late repeat of the paid event:");
  });
  await step("a disabled rule stops future rewards and keeps earned coins", async () => {
    const u = await member("plus");
    await grant(u, "sub_6", "in_6a", "plus", "month", day(0), day(31));
    await rule("plus", "month", 100, false);
    eq(await grant(u, "sub_6", "in_6b", "plus", "month", day(31), day(59)), 0);
    eq(await balance(u), 100);
    await rule("plus", "month", 100, true);
  });

  console.log("\nQuests");
  const quests = (u) => asUser(u, (tx) => tx`select * from app.my_quests()`);
  const claim = (u, id) => asUser(u, (tx) => tx`select app.quest_claim(${id}) as r`).then((r) => r[0].r);
  const post = async (author, community = null) => (await admin`insert into public.posts (author_id, type, body, community_id) values (${author}, 'text', 'hello there', ${community}) returning id`)[0].id;
  await step("an unfinished quest can't be claimed", async () => {
    const u = await member();
    const q = (await quests(u)).find((x) => x.slug === "daily-reply");
    eq(q.progress, 0);
    await rejects("TG425", claim(u, q.id));
  });
  await step("progress comes from real rows: own posts and repeated comments don't count", async () => {
    const [u, v] = [await member(), await member()];
    const [own, p1, p2] = [await post(u), await post(v), await post(v)];
    const comment = (p) => admin`insert into public.comments (post_id, author_id, body) values (${p}, ${u}, 'nice')`;
    const progress = async () => (await quests(u)).find((x) => x.slug === "daily-reply").progress;
    await comment(own);
    eq(await progress(), 0, "own post:");
    await comment(p1);
    await comment(p1);
    eq(await progress(), 1, "same post twice:");
    await comment(p2);
    eq(await progress(), 2);
  });
  await step("claiming pays once, also in parallel; the next day opens it again", async () => {
    const [u, v] = [await member(), await member()];
    for (let i = 0; i < 3; i++) await admin`insert into public.likes (user_id, post_id) values (${u}, ${await post(v)})`;
    const q = (await quests(u)).find((x) => x.slug === "daily-like");
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => claim(u, q.id)));
    eq(results.filter((r) => r.status === "fulfilled").length, 1);
    eq(await balance(u), q.reward_coins);
    await rejects("TG409", claim(u, q.id));
    if (!(await quests(u)).find((x) => x.slug === "daily-like").claimed_at) throw new Error("claim not shown");
    await admin`update public.quest_claims set period_key = '2020-01-01' where user_id = ${u}`;
    eq((await claim(u, q.id)).balance, q.reward_coins * 2);
  });
  await step("taking a like back before claiming takes the progress back", async () => {
    const [u, v] = [await member(), await member()];
    const p = await post(v);
    await admin`insert into public.likes (user_id, post_id) values (${u}, ${p})`;
    await admin`delete from public.likes where user_id = ${u} and post_id = ${p}`;
    eq((await quests(u)).find((x) => x.slug === "daily-like").progress, 0);
  });
  await step("profile, friends and useful-feedback quests", async () => {
    const [u, v] = [await member(), await member()];
    const by = async (slug) => (await quests(u)).find((x) => x.slug === slug);
    eq((await by("profile-ready")).progress, 0);
    await admin`update public.profiles set bio = 'I play football on Sundays.', languages = '{en}' where user_id = ${u}`;
    eq((await by("profile-ready")).progress, 2);
    const [a, b] = [u, v].sort();
    await admin`insert into public.friendships (user_a, user_b) values (${a}, ${b})`;
    eq((await claim(u, (await by("first-friend")).id)).coins, 100);
    await asUser(u, (tx) => tx`insert into public.feedback_submissions (user_id, category, description) values (${u}, 'bug', 'The button does nothing.')`);
    eq((await by("useful-feedback")).progress, 0, "submitting alone:");
    await admin`update public.feedback_submissions set useful_at = now() where user_id = ${u}`;
    eq((await by("useful-feedback")).progress, 1);
  });
  await step("shared quests need everyone's progress and your own part", async () => {
    const [u, v] = [await member(), await member()];
    const [q] = await admin`
      insert into public.quests (slug, category, title, metric, target, scope, cadence, reward_coins, status)
      values ('shared-test', 'community', 'Shared test', 'community_posts', 2, 'shared', 'once', 30, 'active') returning id`;
    const [c] = await admin`select id from public.communities limit 1`;
    const community = c?.id ?? (await admin`insert into public.communities (slug, name, owner_id) values ('coins-test', 'Coins test', ${v}) returning id`)[0].id;
    await post(v, community);
    await post(v, community);
    const mine = (await quests(u)).find((x) => x.slug === "shared-test");
    eq([mine.progress, mine.contributed], [2, false]);
    await rejects("TG425", claim(u, q.id));
    await post(u, community);
    eq((await claim(u, q.id)).coins, 30);
  });
  await step("ended quests can't be claimed and aren't listed", async () => {
    const u = await member();
    const [q] = await admin`
      insert into public.quests (slug, category, title, metric, target, reward_coins, status, ends_at)
      values ('ended-test', 'limited', 'Ended test', 'posts', 1, 30, 'active', now() - interval '1 minute') returning id`;
    await rejects("TG410", claim(u, q.id));
    eq((await quests(u)).some((x) => x.slug === "ended-test"), false);
  });

  console.log("\nCustomization and account deletion");
  const apply = (u, slot, id) => asUser(u, (tx) => tx`select app.cosmetic_apply(${slot}, ${id})`);
  await step("only owned items, only in their own spot, and they can be removed", async () => {
    const u = await member();
    await give(u, 1000);
    await rejects("TG403", apply(u, "banner", contour.id));
    await buy(u, contour);
    await rejects("TG404", apply(u, "frame", contour.id));
    await rejects("TG404", apply(u, "user", contour.id));
    await apply(u, "banner", contour.id);
    eq((await admin`select banner_id from public.profile_cosmetics where user_id = ${u}`)[0].banner_id, contour.id);
    await apply(u, "banner", null);
    eq((await admin`select banner_id from public.profile_cosmetics where user_id = ${u}`)[0].banner_id, null);
  });
  await step("feedback: members can't set status, write team replies or read others' feedback", async () => {
    const [u, v] = [await member(), await member()];
    await rejects("42501", asUser(u, (tx) => tx`insert into public.feedback_submissions (user_id, category, description, status) values (${u}, 'bug', 'A real problem here.', 'completed')`));
    const [f] = await asUser(u, (tx) => tx`insert into public.feedback_submissions (user_id, category, description) values (${u}, 'bug', 'A real problem here.') returning id`);
    await rejects("42501", asUser(u, (tx) => tx`insert into public.feedback_events (feedback_id, kind, message) values (${f.id}, 'reply', 'forged')`));
    eq((await asUser(u, (tx) => tx`update public.feedback_submissions set useful_at = now() where id = ${f.id} returning id`)).length, 0, "self-marked useful:");
    await admin`insert into public.feedback_events (feedback_id, kind, message, internal) values (${f.id}, 'note', 'team only', true), (${f.id}, 'reply', 'thanks', false)`;
    eq((await asUser(u, (tx) => tx`select message from public.feedback_events where feedback_id = ${f.id}`)).map((e) => e.message), ["thanks"]);
    eq((await asUser(v, (tx) => tx`select 1 from public.feedback_submissions where id = ${f.id}`)).length, 0);
  });
  await step("deleting an account removes its coins, purchases and feedback", async () => {
    const u = await member("plus");
    await grant(u, "sub_9", "in_9", "plus", "month", day(0), day(31));
    await buy(u, await item("marker"));
    await admin`delete from public.users where id = ${u}`;
    const [r] = await admin`
      select (select count(*)::int from public.coin_wallets where user_id = ${u}) + (select count(*)::int from public.coin_transactions where user_id = ${u})
             + (select count(*)::int from public.shop_purchases where user_id = ${u}) + (select count(*)::int from public.coin_subscription_rewards where user_id = ${u}) as n`;
    eq(r.n, 0);
  });
  await step("every wallet equals the sum of its ledger", async () => {
    const bad = await admin`
      select w.user_id from public.coin_wallets w
       where w.balance <> coalesce((select sum(amount) from public.coin_transactions t where t.user_id = w.user_id), 0)
          or w.balance <> w.lifetime_earned - w.lifetime_spent - coalesce((select -sum(amount) from public.coin_transactions t where t.user_id = w.user_id and t.amount < 0 and t.kind not in ('purchase')), 0)`;
    eq(bad.length, 0, "wallets out of balance:");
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
