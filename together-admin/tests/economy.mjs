import assert from "node:assert/strict";
import crypto from "node:crypto";
import sharp from "sharp";

/** Coins, Shop, Quests and Feedback management: every rule runs against the real routes and the test database. */
export async function economyTests({ step, sql, owner, client, users, expectStatus }) {
  const put = (p, body, o) => owner.request("PUT", p, { ...o, body });
  const del = (p, body, o) => owner.request("DELETE", p, { ...o, body });
  const reason = "Automated economy test";
  /** The upload route reads the raw image, not JSON. */
  const upload = async (kind, bytes, type = "image/png") => {
    const res = await fetch(`${owner.base}/api/shop/assets?kind=${kind}`, {
      method: "POST",
      headers: {
        "user-agent": owner.ua, "x-forwarded-for": owner.ip, origin: owner.origin, "content-type": type, "x-csrf-token": owner.csrf,
        cookie: [...owner.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
      },
      body: bytes,
    });
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, text, headers: res.headers };
  };
  const balanceOf = async (id) => (await sql`select balance from public.coin_wallets where user_id = ${id}`)[0]?.balance ?? 0;
  const auditCount = async (action, target) => (await sql`select count(*)::int as n from owner_admin.audit_log where action = ${action} and (${target ?? null}::text is null or target_id = ${target ?? null})`)[0].n;

  await step("economy: every new API needs a session, and changes need the CSRF token", async () => {
    const anon = client({ ip: "198.51.100.60" });
    for (const p of ["/api/coins", "/api/coins/wallets", "/api/coins/ledger", "/api/shop/items", "/api/shop/collections", "/api/shop/purchases", "/api/quests", "/api/feedback"]) {
      expectStatus(await anon.get(p), 401, "unauthorized");
    }
    expectStatus(await anon.post("/api/coins/adjust", { userId: users.alice, amount: 5, requestId: crypto.randomUUID(), reason }), 401);
    expectStatus(await owner.post("/api/coins/adjust", { userId: users.alice, amount: 5, requestId: crypto.randomUUID(), reason }, { csrf: false }), 403);
    expectStatus(await owner.request("PUT", "/api/coins/rewards", { body: { rules: [], reason }, csrf: false }), 403);
    expectStatus(await owner.post("/api/shop/items", { item: {}, reason }, { csrf: false }), 403);
    expectStatus(await owner.post("/api/quests", {}, { csrf: false }), 403);
    assert.equal(await balanceOf(users.alice), 0, "nothing was posted");
  });

  await step("coins: plan rewards start at 0 and off, are validated, saved and audited", async () => {
    const r = await owner.get("/api/coins?range=30d");
    expectStatus(r, 200);
    assert.ok(r.data.rules.length >= 6);
    for (const rule of r.data.rules) assert.equal(rule.enabled, false, "no reward is invented: every rule starts disabled");
    const bad = await put("/api/coins/rewards", { rules: [{ plan: "plus", interval: "month", coins: -1, enabled: true }], reason });
    expectStatus(bad, 400, "invalid");
    assert.ok(Object.keys(bad.data.error.fields).some((k) => k.startsWith("rules.0.coins")));
    expectStatus(await put("/api/coins/rewards", { rules: [{ plan: "free", interval: "month", coins: 5, enabled: true }], reason }), 400);
    const ok = await put("/api/coins/rewards", { rules: [{ plan: "plus", interval: "month", coins: 150, enabled: true }], reason });
    expectStatus(ok, 200);
    assert.equal(ok.data.changed, 1);
    const [row] = await sql`select coins, enabled, updated_by from public.coin_reward_rules where plan = 'plus' and interval = 'month'`;
    assert.equal(row.coins, 150);
    assert.equal(row.enabled, true);
    assert.ok(row.updated_by, "who changed it is stored");
    assert.equal((await put("/api/coins/rewards", { rules: [{ plan: "plus", interval: "month", coins: 150, enabled: true }], reason })).data.changed, 0);
    assert.equal(await auditCount("coins.rewards_changed"), 1);
    await sql`update public.coin_reward_rules set coins = 0, enabled = false where plan = 'plus' and interval = 'month'`;
    // The console saves every row it shows (one per plan and billing period, PREMIUM included).
    const all = (await owner.get("/api/coins?range=30d")).data.rules.map((x) => ({ plan: x.plan, interval: x.interval, coins: x.coins, enabled: x.enabled }));
    assert.ok(all.some((x) => x.plan === "premium"), "PREMIUM rewards are listed");
    const premium = all.find((x) => x.plan === "premium" && x.interval === "month");
    Object.assign(premium, { coins: 90, enabled: true });
    const whole = await put("/api/coins/rewards", { rules: all, reason });
    expectStatus(whole, 200);
    assert.equal(whole.data.changed, 1);
    await sql`update public.coin_reward_rules set coins = 0, enabled = false where plan = 'premium' and interval = 'month'`;
  });

  await step("coins: an adjustment posts once per request id, notifies once and never goes below zero", async () => {
    const requestId = crypto.randomUUID();
    const body = { userId: users.alice, amount: 40, note: "Event prize", requestId, reason };
    const first = await owner.post("/api/coins/adjust", body);
    expectStatus(first, 200);
    assert.equal(first.data.balance, 40);
    const again = await owner.post("/api/coins/adjust", body);
    expectStatus(again, 200);
    assert.equal(again.data.balance, 40);
    assert.equal(again.data.repeated, true);
    const [{ n }] = await sql`select count(*)::int as n from public.coin_transactions where idempotency_key = ${"adjustment:" + requestId}`;
    assert.equal(n, 1);
    const [{ m }] = await sql`select count(*)::int as m from public.notifications where user_id = ${users.alice} and type = 'coins_reward'`;
    assert.equal(m, 1);
    const below = await owner.post("/api/coins/adjust", { ...body, amount: -1000, requestId: crypto.randomUUID() });
    expectStatus(below, 409);
    assert.equal(await balanceOf(users.alice), 40);
    expectStatus(await owner.post("/api/coins/adjust", { ...body, amount: 0, requestId: crypto.randomUUID() }), 400);
    expectStatus(await owner.post("/api/coins/adjust", { ...body, userId: crypto.randomUUID(), requestId: crypto.randomUUID() }), 404);
    const wallets = await owner.get("/api/coins/wallets?q=alice");
    expectStatus(wallets, 200);
    assert.equal(wallets.data.items[0]?.balance, 40);
    const ledger = await owner.get("/api/coins/ledger?kind=team_adjustment");
    expectStatus(ledger, 200);
    assert.equal(ledger.data.total, 1);
    assert.equal(await auditCount("coins.adjusted", users.alice), 1);
  });

  let itemId = null;
  await step("shop: items start as drafts, presets are checked, and status changes refuse stale writes", async () => {
    const item = { kind: "banner", name: "Harness Banner", description: "", rarity: "rare", price: 30, planRequired: "free", collectionId: null, art: { type: "preset", preset: "aurora", colors: ["#5a14fb"] }, availableFrom: null, availableUntil: null, stockLimit: null, featured: false, sortOrder: 0 };
    const wrongPreset = await owner.post("/api/shop/items", { item, reason });
    expectStatus(wrongPreset, 400, "invalid");
    assert.ok("item.art.preset" in wrongPreset.data.error.fields, JSON.stringify(wrongPreset.data.error.fields));
    const wrongDates = await owner.post("/api/shop/items", { item: { ...item, art: { ...item.art, preset: "contour" }, availableFrom: "2027-01-02T00:00:00Z", availableUntil: "2027-01-01T00:00:00Z" }, reason });
    expectStatus(wrongDates, 400);
    assert.ok("item.availableUntil" in wrongDates.data.error.fields);
    expectStatus(await owner.post("/api/shop/items", { item: { ...item, art: { ...item.art, preset: "contour" } } }), 400);
    const created = await owner.post("/api/shop/items", { item: { ...item, art: { ...item.art, preset: "contour" } }, reason });
    expectStatus(created, 200);
    itemId = created.data.id;
    const [row] = await sql`select status, price_coins, design from public.shop_items where id = ${itemId}`;
    assert.equal(row.status, "draft");
    assert.equal(row.price_coins, 30);
    assert.equal(row.design.preset, "contour");
    const publish = { status: "active", expected: "draft", reason };
    expectStatus(await owner.patch(`/api/shop/items/${itemId}`, publish), 200);
    expectStatus(await owner.patch(`/api/shop/items/${itemId}`, publish), 409);
    expectStatus(await del(`/api/shop/items/${itemId}`, { reason }), 409);
    const list = await owner.get("/api/shop/items?status=active&q=Harness");
    expectStatus(list, 200);
    assert.equal(list.data.items.length, 1);
    const draft = await owner.post("/api/shop/items", { item: { ...item, name: "Harness Draft", art: { ...item.art, preset: "hills" } }, reason });
    expectStatus(draft, 200);
    expectStatus(await del(`/api/shop/items/${draft.data.id}`, { reason }), 200);
    assert.equal((await sql`select count(*)::int as n from public.shop_items where id = ${draft.data.id}`)[0].n, 0);
    expectStatus(await owner.patch(`/api/shop/items/${crypto.randomUUID()}`, publish), 404);
    assert.equal(await auditCount("shop.item_published", itemId), 1);
  });

  await step("shop: uploads are re-encoded to WebP without metadata and served only to the owner", async () => {
    const png = await sharp({ create: { width: 1800, height: 600, channels: 3, background: { r: 90, g: 20, b: 251 } } })
      .withMetadata({ exif: { IFD0: { Copyright: "harness-secret-exif" } } }).png().toBuffer();
    const r = await upload("banner", png);
    expectStatus(r, 200);
    assert.match(r.data.id, /^[0-9a-f-]{36}$/);
    const [a] = await sql`select mime, width, data from public.shop_assets where id = ${r.data.id}`;
    assert.equal(a.mime, "image/webp");
    assert.ok(a.width <= 1800);
    assert.ok(!Buffer.from(a.data).includes("harness-secret-exif"), "metadata is stripped");
    const img = await owner.get(`/api/shop/assets/${r.data.id}`);
    expectStatus(img, 200);
    assert.equal(img.headers.get("content-type"), "image/webp");
    expectStatus(await client({ ip: "198.51.100.61" }).get(`/api/shop/assets/${r.data.id}`), 401);
    expectStatus(await upload("banner", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml"), 400);
    expectStatus(await upload("not-a-kind", png), 400);
  });

  await step("shop: a refund gives the Coins back once, takes the cosmetic off and frees the stock", async () => {
    await sql`update public.shop_items set sold_count = 1 where id = ${itemId}`;
    const [p] = await sql`insert into public.shop_purchases (user_id, item_id, price_paid) values (${users.alice}, ${itemId}, 30) returning id`;
    await sql`select app.coin_post(${users.alice}, -30, 'purchase', 'shop_item', ${itemId}, ${"purchase:" + p.id}, 'Harness Banner')`;
    await sql`insert into public.profile_cosmetics (user_id, banner_id) values (${users.alice}, ${itemId}) on conflict (user_id) do update set banner_id = excluded.banner_id`;
    assert.equal(await balanceOf(users.alice), 10);
    expectStatus(await owner.post(`/api/shop/purchases/${p.id}`, {}), 400);
    const r = await owner.post(`/api/shop/purchases/${p.id}`, { reason });
    expectStatus(r, 200);
    assert.equal(r.data.balance, 40);
    expectStatus(await owner.post(`/api/shop/purchases/${p.id}`, { reason }), 409);
    assert.equal(await balanceOf(users.alice), 40);
    const [pc] = await sql`select banner_id from public.profile_cosmetics where user_id = ${users.alice}`;
    assert.equal(pc.banner_id, null);
    const [i] = await sql`select sold_count from public.shop_items where id = ${itemId}`;
    assert.equal(i.sold_count, 0);
    const [w] = await sql`select lifetime_spent from public.coin_wallets where user_id = ${users.alice}`;
    assert.equal(Number(w.lifetime_spent), 0, "a refunded purchase is not counted as spent");
    expectStatus(await owner.patch(`/api/shop/items/${itemId}`, { status: "draft", expected: "active", reason }), 409);
    const list = await owner.get("/api/shop/purchases?state=refunded");
    expectStatus(list, 200);
    assert.equal(list.data.items.length, 1);
  });

  await step("quests: the editor rules match the member rules, and only unclaimed drafts can be deleted", async () => {
    const base = { category: "daily", title: "Harness daily", description: "", metric: "likes", target: 3, cadence: "once", reward: 5, startsAt: null, endsAt: null, sortOrder: 0, reason };
    const limited = await owner.post("/api/quests", { ...base, category: "limited" });
    expectStatus(limited, 400);
    assert.ok("endsAt" in limited.data.error.fields);
    expectStatus(await owner.post("/api/quests", { ...base, metric: "profile_steps", target: 9 }), 400);
    expectStatus(await owner.post("/api/quests", { ...base, reward: 0 }), 400);
    expectStatus(await owner.post("/api/quests", { ...base, metric: "money" }), 400);
    const created = await owner.post("/api/quests", base);
    expectStatus(created, 200);
    const id = created.data.id;
    const [q] = await sql`select status, cadence, scope, reward_coins from public.quests where id = ${id}`;
    assert.equal(q.status, "draft");
    assert.equal(q.cadence, "daily", "a daily quest always repeats daily");
    assert.equal(q.reward_coins, 5);
    expectStatus(await owner.patch(`/api/quests/${id}`, { status: "active", expected: "draft", reason }), 200);
    expectStatus(await owner.patch(`/api/quests/${id}`, { status: "active", expected: "draft", reason }), 409);
    expectStatus(await del(`/api/quests/${id}`, { reason }), 409);
    expectStatus(await owner.patch(`/api/quests/${id}`, { status: "retired", expected: "active", reason }), 200);
    const draft = await owner.post("/api/quests", { ...base, title: "Harness draft" });
    expectStatus(await del(`/api/quests/${draft.data.id}`, { reason }), 200);
    assert.equal(await auditCount("quests.published", id), 1);
  });

  await step("feedback: status changes need the current status, replies notify, notes stay internal", async () => {
    const [f] = await sql`insert into public.feedback_submissions (user_id, category, title, description, page) values (${users.bob}, 'feature', 'Harness idea', 'Please add a harness test for this screen.', '/shop') returning id`;
    await sql`insert into public.feedback_events (feedback_id, kind, to_status) values (${f.id}, 'submitted', 'received')`;
    const list = await owner.get("/api/feedback?status=open&q=Harness");
    expectStatus(list, 200);
    assert.equal(list.data.items.length, 1);
    expectStatus(await owner.get(`/api/feedback/${crypto.randomUUID()}`), 404);
    expectStatus(await owner.get("/api/feedback/not-a-uuid"), 400);
    const route = `/api/feedback/${f.id}`;
    expectStatus(await owner.post(route, { action: "status", status: "planned", expected: "under_review", message: "" }), 409);
    expectStatus(await owner.post(route, { action: "status", status: "shipped", expected: "received" }), 400);
    expectStatus(await owner.post(route, { action: "status", status: "planned", expected: "received", message: "We like it." }), 200);
    expectStatus(await owner.post(route, { action: "reply", message: "Thanks, it is planned." }), 200);
    expectStatus(await owner.post(route, { action: "note", message: "Internal: ask design first." }), 200);
    const notes = await sql`select type, data from public.notifications where user_id = ${users.bob} and entity_id = ${f.id} order by created_at`;
    assert.equal(notes.length, 2, "status change and answer notify, the note does not");
    assert.ok(!JSON.stringify(notes).includes("Internal"), "notes never reach the member");
    const detail = await owner.get(route);
    expectStatus(detail, 200);
    assert.equal(detail.data.status, "planned");
    assert.deepEqual(detail.data.events.map((e) => e.kind), ["submitted", "status", "reply", "note"]);
    assert.equal(detail.data.events.find((e) => e.kind === "note").internal, true);
    expectStatus(await owner.get(`${route}/screenshot`), 404);
  });

  await step("feedback: only a reasoned team decision marks it useful, and hiding it removes the mark", async () => {
    const [f] = await sql`select id from public.feedback_submissions where title = 'Harness idea'`;
    const route = `/api/feedback/${f.id}`;
    expectStatus(await owner.post(route, { action: "useful", useful: true }), 400);
    expectStatus(await owner.post(route, { action: "useful", useful: true, reason }), 200);
    expectStatus(await owner.post(route, { action: "useful", useful: true, reason }), 409);
    expectStatus(await owner.post(route, { action: "moderate", reason }), 200);
    const [hidden] = await sql`select useful_at, moderated_at from public.feedback_submissions where id = ${f.id}`;
    assert.equal(hidden.useful_at, null);
    assert.ok(hidden.moderated_at);
    expectStatus(await owner.post(route, { action: "useful", useful: true, reason }), 409);
    expectStatus(await owner.post(route, { action: "reply", message: "Not sent to a hidden submission." }), 200);
    const [{ n }] = await sql`select count(*)::int as n from public.notifications where entity_id = ${f.id}`;
    assert.equal(n, 2, "hidden feedback sends no notification");
    expectStatus(await owner.post(route, { action: "restore", reason }), 200);
    expectStatus(await owner.post(route, { action: "restore", reason }), 409);
    assert.equal(await auditCount("feedback.marked_useful", f.id), 1);
    assert.equal(await auditCount("feedback.moderated", f.id), 1);
  });
}
