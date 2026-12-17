// End-to-end steps for the Shop, TOGETHER Coins, Quests and the Feedback Center.
// Called by tests/e2e.mjs with its running server, accounts and helpers.
import crypto from "node:crypto";
import postgres from "postgres";
import { adminDatabaseUrl } from "../../scripts/lib/env.mjs";

export async function shopScenario({ step, assert, expectStatus, signWebhook, subscriptionEvent, png, people, run, fakeStripe, prices }) {
  const { anna, ben, tim } = people;
  const admin = postgres(adminDatabaseUrl(process.env, process.env.DB_NAME || "together"), { max: 2, onnotice: () => {} });
  const give = (c, amount) => admin`select app.coin_post(${c.id}, ${amount}, 'team_adjustment', 'test', null, ${`e2e:${crypto.randomUUID()}`}, 'e2e')`;
  const balance = async (c) => (await c.get("/api/shop/coins")).body.balance;
  const rules = await admin`select plan, interval, coins, enabled from public.coin_reward_rules`;
  const put = (c, url, body) => c.req("PUT", url, body);

  try {
    console.log("\nShop, Coins & customization");
    let shop;
    const item = (kind, test = () => true) => shop.items.find((i) => i.kind === kind && i.planRequired === "free" && !i.owned && test(i));
    await step("the shop needs an account and lists real items with prices", async () => {
      const fresh = new anna.constructor("guest");
      expectStatus(await fresh.get("/api/shop"), 401);
      const r = await anna.get("/api/shop");
      expectStatus(r, 200);
      shop = r.body;
      assert(shop.balance === 0, `new member starts with ${shop.balance} Coins`);
      assert(shop.items.length >= 20 && shop.items.every((i) => i.name && i.description && i.price >= 0 && i.rarity), "incomplete items");
      assert(shop.items.filter((i) => i.planRequired === "free").length >= 10, "Free members have too little to buy");
      assert(shop.items.some((i) => i.planRequired === "premium" && i.eligible === false), "plan requirement not shown");
    });
    await step("buying without enough Coins changes nothing", async () => {
      const r = await anna.post(`/api/shop/items/${item("banner").id}/purchase`, { price: item("banner").price });
      expectStatus(r, 402);
      assert((await balance(anna)) === 0, "balance changed");
    });
    await step("the browser can't set a balance, a price or a reward", async () => {
      const b = item("banner");
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const r = await anna.req(method, "/api/shop/coins", method === "DELETE" ? undefined : { balance: 9999, amount: 9999 });
        assert(r.status === 405 || r.status === 404, `${method} /api/shop/coins → ${r.status}`);
      }
      await give(anna, 2000);
      expectStatus(await anna.post(`/api/shop/items/${b.id}/purchase`, { price: 1 }), 409, "forged price");
      expectStatus(await anna.post(`/api/shop/items/${b.id}/purchase`, { price: -5 }), 400, "negative price");
      assert((await balance(anna)) === 2000, "balance changed");
    });
    const frame = item("avatar_frame");
    await step("a purchase takes the Coins once, even when clicked five times", async () => {
      const all = await Promise.all(Array.from({ length: 5 }, () => anna.post(`/api/shop/items/${frame.id}/purchase`, { price: frame.price })));
      const ok = all.filter((r) => r.status === 200).length;
      assert(ok === 1 && all.every((r) => [200, 409].includes(r.status)), all.map((r) => r.status).join(","));
      assert((await balance(anna)) === 2000 - frame.price, `balance ${await balance(anna)}`);
      const w = (await anna.get("/api/shop/coins")).body;
      assert(w.entries.filter((e) => e.kind === "purchase").length === 1, "purchase not recorded exactly once");
    });
    await step("plan items stay locked for members without that plan", async () => {
      const locked = shop.items.find((i) => i.planRequired === "premium");
      const before = await balance(anna);
      expectStatus(await anna.post(`/api/shop/items/${locked.id}/purchase`, { price: locked.price }), 403);
      assert((await balance(anna)) === before, "balance changed");
    });
    await step("only owned cosmetics can be used, and others see them", async () => {
      const other = item("banner");
      expectStatus(await put(anna, "/api/shop/customize", { slot: "banner", itemId: other.id }), 403, "not owned");
      expectStatus(await put(anna, "/api/shop/customize", { slot: "banner", itemId: frame.id }), 404, "wrong spot");
      const r = await put(anna, "/api/shop/customize", { slot: "frame", itemId: frame.id });
      expectStatus(r, 200);
      const seen = await ben.get(`/api/users/${anna.nickname}`);
      expectStatus(seen, 200);
      assert(seen.body.profile.equipped.frame?.id === frame.id, JSON.stringify(seen.body.profile.equipped));
      const batch = await ben.get(`/api/cosmetics?ids=${anna.id},${ben.id}`);
      assert(batch.body.items[anna.id]?.frame?.id === frame.id && !batch.body.items[ben.id], JSON.stringify(batch.body));
    });
    await step("a cosmetic can be taken off again", async () => {
      const r = await put(anna, "/api/shop/customize", { slot: "frame", itemId: null });
      expectStatus(r, 200);
      assert(!(await ben.get(`/api/users/${anna.nickname}`)).body.profile.equipped.frame, "still shown");
      expectStatus(await put(anna, "/api/shop/customize", { slot: "frame", itemId: frame.id }), 200);
    });
    await step("team artwork is public only once its item is published", async () => {
      const bytes = Buffer.from("RIFF\x1a\x00\x00\x00WEBPVP8L\x0d\x00\x00\x00/\x00\x00\x00\x10\x07\x10\x11\x11\x88\x88\xfe\x07\x00", "latin1");
      const [a] = await admin`insert into public.shop_assets (mime, width, height, size_bytes, sha256, data)
        values ('image/webp', 1, 1, ${bytes.length}, ${crypto.createHash("sha256").update(bytes).digest("hex") + "-e2e"}, ${bytes}) returning id`;
      const [i] = await admin`insert into public.shop_items (slug, kind, name, price_coins, asset_id, design)
        values (${"e2e-art-" + crypto.randomUUID().slice(0, 8)}, 'banner', 'E2E artwork', 10, ${a.id}, '{}') returning id`;
      try {
        const url = `${anna.base}/api/shop/assets/${a.id}`;
        assert((await fetch(url)).status === 404, "draft artwork is served");
        await admin`update public.shop_items set status = 'active' where id = ${i.id}`;
        const r = await fetch(url);
        assert(r.status === 200 && r.headers.get("content-type") === "image/webp" && r.headers.get("x-content-type-options") === "nosniff", `published artwork: ${r.status}`);
        assert((await fetch(`${anna.base}/api/shop/assets/not-an-id`)).status === 400, "ids are validated");
      } finally {
        await admin`delete from public.shop_items where id = ${i.id}`;
        await admin`delete from public.shop_assets where id = ${a.id}`;
      }
    });

    console.log("\nQuests");
    await step("quest progress is counted from real activity; unfinished quests pay nothing", async () => {
      const r = await anna.get("/api/shop/quests");
      expectStatus(r, 200);
      assert(r.body.items.length >= 8, `${r.body.items.length} quests`);
      const open = r.body.items.find((q) => q.status === "open");
      const before = await balance(anna);
      expectStatus(await anna.post(`/api/shop/quests/${open.id}/claim`, { progress: 999, status: "ready" }), 400, "unfinished quest");
      assert((await balance(anna)) === before, "paid for an unfinished quest");
    });
    await step("a finished quest pays once, also for parallel claims", async () => {
      const ready = (await anna.get("/api/shop/quests")).body.items.find((q) => q.status === "ready");
      assert(ready, "no finished quest after everything Anna did in this run");
      const before = await balance(anna);
      const all = await Promise.all(Array.from({ length: 4 }, () => anna.post(`/api/shop/quests/${ready.id}/claim`)));
      assert(all.filter((r) => r.status === 200).length === 1, all.map((r) => r.status).join(","));
      assert((await balance(anna)) === before + ready.reward, `balance ${before} → ${await balance(anna)}, reward ${ready.reward}`);
      const after = (await anna.get("/api/shop/quests")).body.items.find((q) => q.id === ready.id);
      assert(after.status === "claimed", after.status);
    });

    console.log("\nCoins for paid subscriptions");
    const DAY = 86_400;
    const now = Math.floor(Date.now() / 1000);
    const subId = `sub_e2e_coins_${run}`;
    const subscription = (plan, status = "active") => {
      const evt = subscriptionEvent("customer.subscription.updated", { id: subId, userId: anna.id, plan, status });
      fakeStripe?.subscriptions.set(subId, evt.data.object);
      return evt;
    };
    const invoice = (id, plan, { type = "invoice.paid", paid = 299, start = now, days = 30 } = {}) => ({
      id: `evt_e2e_${crypto.randomBytes(8).toString("hex")}`, object: "event", type, created: now, api_version: "2026-11-18.endive",
      data: { object: {
        id, object: "invoice", customer: `cus_e2e_${run}`, currency: "eur", amount_paid: type === "invoice.paid" ? paid : 0, amount_due: paid, total: paid,
        status: type === "invoice.paid" ? "paid" : "open", billing_reason: "subscription_cycle",
        parent: { type: "subscription_details", subscription_details: { subscription: subId } },
        lines: { object: "list", data: [{ id: `il_${id}`, object: "line_item", amount: paid, period: { start, end: start + days * DAY }, pricing: { type: "price_details", price_details: { price: prices[plan], product: "prod_e2e" } } }] },
      } },
    });
    const stripeStep = (name, fn) => step(name, async () => {
      if (!fakeStripe) throw new Error("skipped: needs the test server started by this script");
      await fn();
    });
    const inv = (n) => `in_e2e_${run}_${n}`;
    let base = 0;

    await stripeStep("no Coins while the owner has set no reward amounts", async () => {
      await admin`update public.coin_reward_rules set enabled = false, coins = 0`;
      expectStatus(await signWebhook(subscription("premium")), 200);
      base = await balance(anna);
      expectStatus(await signWebhook(invoice(inv("zero"), "premium", { start: now - 31 * DAY })), 200);
      assert((await balance(anna)) === base, "paid without a configured amount");
      await admin`update public.coin_reward_rules set enabled = true, coins = case plan when 'premium' then 111 when 'master' then 333 else 77 end where interval = 'month'`;
    });
    await stripeStep("a verified payment pays the plan's Coins once (same and repeated events)", async () => {
      const evt = invoice(inv("a"), "premium");
      const rs = await Promise.all([signWebhook(evt), signWebhook(evt)]);
      assert(rs.every((r) => r.status === 200), rs.map((r) => r.status).join(","));
      expectStatus(await signWebhook(evt), 200);
      expectStatus(await signWebhook(invoice(inv("a"), "premium")), 200, "new event, same invoice");
      expectStatus(await signWebhook(invoice(inv("a2"), "premium")), 200, "second invoice, same period");
      assert((await balance(anna)) === base + 111, `expected +111, got ${(await balance(anna)) - base}`);
      const n = (await anna.get("/api/notifications")).body.items?.filter((x) => x.type === "coins_reward").length;
      assert(n === 1, `${n} reward notifications`);
    });
    await stripeStep("a forged payment event is rejected", async () => {
      const evt = invoice(inv("forged"), "master", { start: now + 60 * DAY });
      const base2 = await balance(anna);
      const res = await fetch(`${anna.base}/api/stripe/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": "t=1,v1=00" }, body: JSON.stringify(evt) });
      assert(res.status === 400, `HTTP ${res.status}`);
      assert((await balance(anna)) === base2, "paid for an unsigned event");
    });
    await stripeStep("a failed payment pays nothing", async () => {
      const before = await balance(anna);
      expectStatus(await signWebhook(invoice(inv("fail"), "premium", { type: "invoice.payment_failed", start: now + 30 * DAY })), 200);
      assert((await balance(anna)) === before, "paid for a failed payment");
    });
    await stripeStep("a move to a higher-reward plan in the same period only adds the difference; a lower one pays its amount next period", async () => {
      expectStatus(await signWebhook(subscription("master")), 200);
      expectStatus(await signWebhook(invoice(inv("up"), "master", { paid: 500 })), 200);
      assert((await balance(anna)) === base + 333, `after upgrade: +${(await balance(anna)) - base}`);
      expectStatus(await signWebhook(subscription("premium")), 200);
      expectStatus(await signWebhook(invoice(inv("down"), "premium", { start: now + 30 * DAY })), 200);
      assert((await balance(anna)) === base + 333 + 111, `after downgrade: +${(await balance(anna)) - base}`);
    });
    await stripeStep("a refund takes back that invoice's Coins and marks the payment", async () => {
      const pi = `pi_e2e_${run}`;
      fakeStripe.invoicePayments.set(pi, [inv("down")]);
      const charge = { id: `evt_e2e_${crypto.randomBytes(8).toString("hex")}`, object: "event", type: "charge.refunded", created: now, api_version: "2026-11-18.endive", data: { object: { id: `ch_e2e_${run}`, object: "charge", payment_intent: pi, amount: 299, amount_refunded: 299, refunded: true } } };
      expectStatus(await signWebhook(charge), 200);
      expectStatus(await signWebhook({ ...charge, id: `${charge.id}b` }), 200);
      assert((await balance(anna)) === base + 333, `after refund: +${(await balance(anna)) - base}`);
      const [p] = await admin`select status from public.payments where stripe_invoice_id = ${inv("down")}`;
      assert(p?.status === "refunded", JSON.stringify(p));
    });
    await stripeStep("cancelling keeps earned Coins and bought cosmetics", async () => {
      const before = await balance(anna);
      const evt = subscriptionEvent("customer.subscription.deleted", { id: subId, userId: anna.id, plan: "premium", status: "canceled" });
      fakeStripe.subscriptions.set(subId, evt.data.object);
      expectStatus(await signWebhook(evt), 200);
      const me = await anna.get("/api/auth/me");
      assert(me.body.user.plan === "free", me.body.user.plan);
      assert((await balance(anna)) === before, "Coins lost on cancellation");
      assert((await anna.get("/api/shop")).body.items.find((i) => i.id === frame.id).owned, "purchase lost");
    });

    console.log("\nFeedback Center");
    const form = (fields, screenshot) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      if (screenshot) fd.set("screenshot", new Blob([screenshot.data], { type: screenshot.type ?? "image/png" }), screenshot.name ?? "screen.png");
      return fd;
    };
    let feedbackId;
    await step("feedback with a screenshot arrives and shows its status", async () => {
      const r = await anna.req("POST", "/api/feedback", form({ category: "bug", title: "Like button", description: `The like button jumps when I tap it quickly (${run}).`, page: "/home" }, { data: await png("#335577", 800, 500) }));
      expectStatus(r, 200);
      const list = await anna.get("/api/feedback");
      expectStatus(list, 200);
      const mine = list.body.items.find((f) => f.description.includes(run));
      assert(mine && mine.status === "received" && mine.hasScreenshot && mine.events.length === 1, JSON.stringify(mine));
      feedbackId = mine.id;
      const shot = await anna.get(`/api/feedback/${feedbackId}/screenshot`);
      expectStatus(shot, 200);
      assert(shot.headers.get("content-type") === "image/webp", shot.headers.get("content-type"));
      assert(/private|no-store/.test(shot.headers.get("cache-control") ?? ""), "screenshot may be cached publicly");
    });
    await step("other members can't read a submission or its screenshot", async () => {
      expectStatus(await ben.get(`/api/feedback/${feedbackId}/screenshot`), 404);
      assert((await ben.get("/api/feedback")).body.items.every((f) => f.id !== feedbackId), "leaked");
    });
    await step("the description is required, the title is not; files must be real images", async () => {
      expectStatus(await tim.req("POST", "/api/feedback", form({ category: "feature", description: "short" })), 400);
      expectStatus(await tim.req("POST", "/api/feedback", form({ category: "nonsense", description: "A long enough description." })), 400);
      expectStatus(await tim.req("POST", "/api/feedback", form({ category: "feature", description: "Please add a calendar view for events." }, { data: Buffer.from("<script>alert(1)</script>"), name: "x.png" })), 400);
      expectStatus(await tim.req("POST", "/api/feedback", form({ category: "feature", description: "Please add a calendar view for events." })), 200);
    });
    await step("the same text twice and floods are stopped", async () => {
      expectStatus(await ben.req("POST", "/api/feedback", form({ category: "general", description: `I enjoy the calm layout of the feed ${run}.` })), 200);
      expectStatus(await ben.req("POST", "/api/feedback", form({ category: "general", description: `I enjoy the calm layout of the feed ${run}.` })), 409);
      let last;
      for (let i = 0; i < 6 && last?.status !== 429; i++) last = await ben.req("POST", "/api/feedback", form({ category: "general", description: `Another thought number ${i} about the layout ${run}.` }));
      expectStatus(last, 429, "flood");
    });
    await step("the data export contains Coins, purchases and feedback", async () => {
      const r = await anna.get("/api/account/export");
      expectStatus(r, 200);
      const text = typeof r.body === "object" && !(r.body instanceof ArrayBuffer) ? JSON.stringify(r.body) : Buffer.from(r.body).toString("utf8");
      assert(text.includes(frame.name) && text.includes("Like button") && text.includes("quest_reward"), "missing data");
    });
  } finally {
    for (const r of rules) await admin`update public.coin_reward_rules set coins = ${r.coins}, enabled = ${r.enabled} where plan = ${r.plan} and interval = ${r.interval}`;
    await admin.end();
  }
}
