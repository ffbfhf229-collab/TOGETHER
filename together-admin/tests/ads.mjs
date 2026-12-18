import assert from "node:assert/strict";

/** Ads: placements, campaigns and statistics through the real routes and the test database. */
export async function adsTests({ step, sql, owner, client, expectStatus }) {
  const put = (p, body, o) => owner.request("PUT", p, { ...o, body });
  const del = (p, body, o) => owner.request("DELETE", p, { ...o, body });
  const reason = "Automated ads test";
  const auditCount = async (action, target) => (await sql`select count(*)::int as n from owner_admin.audit_log where action = ${action} and (${target ?? null}::text is null or target_id = ${target ?? null})`)[0].n;
  const start = new Date(Date.now() - 3600_000).toISOString();
  const base = { name: "Spring test", advertiser: "TOGETHER test", headline: "A placement check", body: "", targetUrl: "https://example.com/", placements: ["feed"], startsAt: start, isTest: true, reason };
  const created = [];

  await step("ads: the API needs a session, and changes need the CSRF token", async () => {
    const anon = client({ ip: "198.51.100.61" });
    expectStatus(await anon.get("/api/ads"), 401);
    expectStatus(await anon.post("/api/ads", base), 401);
    expectStatus(await owner.post("/api/ads", base, { csrf: false }), 403);
    expectStatus(await owner.request("PUT", "/api/ads/placements/feed", { body: { enabled: true, spacing: 6, reason }, csrf: false }), 403);
    assert.equal((await sql`select count(*)::int as n from public.ad_campaigns`)[0].n, 0);
  });

  await step("ads: every placement starts off; no revenue figure exists", async () => {
    const r = await owner.get("/api/ads");
    expectStatus(r, 200);
    assert.deepEqual(r.data.placements.map((p) => `${p.key}:${p.enabled}`), ["feed:false", "videos:false", "friends:false", "search:false"]);
    assert.deepEqual(r.data.totals, { impressions: 0, clicks: 0 });
    assert.ok(!JSON.stringify(r.data).match(/revenue|earn|cents/i), "no invented revenue");
  });

  await step("ads: campaigns are validated (https links, self-hosted images, placements, dates)", async () => {
    const bad = async (patch, field) => {
      const r = await owner.post("/api/ads", { ...base, ...patch });
      expectStatus(r, 400);
      assert.ok(Object.keys(r.data.error.fields ?? {}).some((k) => k.startsWith(field)), `${field}: ${JSON.stringify(r.data.error.fields)}`);
    };
    await bad({ targetUrl: "http://example.com/" }, "targetUrl");
    await bad({ targetUrl: "javascript:alert(1)" }, "targetUrl");
    await bad({ imageUrl: "https://tracker.example/pixel.png" }, "imageUrl");
    await bad({ imageUrl: "/../secret" }, "imageUrl");
    await bad({ placements: [] }, "placements");
    await bad({ placements: ["chats"] }, "placements");
    await bad({ endsAt: new Date(Date.now() - 2 * 3600_000).toISOString() }, "endsAt");
    await bad({ advertiser: "" }, "advertiser");
    expectStatus(await owner.post("/api/ads", { ...base, revenue: 100 }), 400);
    expectStatus(await owner.post("/api/ads", { ...base, reason: "" }), 400);
  });

  await step("ads: create a draft, start it, pause, end; every change is audited", async () => {
    const r = await owner.post("/api/ads", { ...base, placements: ["feed", "search", "feed"], imageUrl: "/landing/event_run_club.webp" });
    expectStatus(r, 200);
    const id = r.data.id;
    created.push(id);
    const [row] = await sql`select status, placements, is_test, adults_only, daily_cap from public.ad_campaigns where id = ${id}`;
    assert.deepEqual([row.status, row.placements, row.is_test, row.adults_only, row.daily_cap], ["draft", ["feed", "search"], true, true, 3]);
    assert.equal(await auditCount("ads.campaign_created", id), 1);
    expectStatus(await owner.patch(`/api/ads/${id}`, { status: "active", expected: "paused", reason }), 409);
    expectStatus(await owner.patch(`/api/ads/${id}`, { status: "active", expected: "draft", reason }), 200);
    expectStatus(await owner.patch(`/api/ads/${id}`, { status: "paused", expected: "active", reason }), 200);
    expectStatus(await put(`/api/ads/${id}`, { ...base, headline: "Changed headline" }), 200);
    assert.equal((await sql`select headline from public.ad_campaigns where id = ${id}`)[0].headline, "Changed headline");
    expectStatus(await del(`/api/ads/${id}`, { reason }), 409);
    expectStatus(await owner.patch(`/api/ads/${id}`, { status: "ended", expected: "paused", reason }), 200);
    for (const a of ["ads.campaign_active", "ads.campaign_paused", "ads.campaign_updated", "ads.campaign_ended"]) assert.equal(await auditCount(a, id), 1, a);
    expectStatus(await owner.patch(`/api/ads/00000000-0000-4000-8000-000000000000`, { status: "active", expected: "draft", reason }), 404);
  });

  await step("ads: a draft never shown can be deleted; one with statistics can't", async () => {
    const r = await owner.post("/api/ads", base);
    expectStatus(r, 200);
    expectStatus(await del(`/api/ads/${r.data.id}`, { reason }), 200);
    assert.equal((await sql`select count(*)::int as n from public.ad_campaigns where id = ${r.data.id}`)[0].n, 0);
    const s = await owner.post("/api/ads", base);
    created.push(s.data.id);
    await sql`insert into public.ad_stats_daily (campaign_id, day, placement, impressions, clicks) values (${s.data.id}, current_date, 'feed', 40, 3)`;
    expectStatus(await del(`/api/ads/${s.data.id}`, { reason }), 409);
  });

  await step("ads: statistics are totals per campaign and period", async () => {
    const r = await owner.get("/api/ads?days=7");
    expectStatus(r, 200);
    assert.deepEqual(r.data.totals, { impressions: 40, clicks: 3 });
    const c = r.data.campaigns.find((x) => x.id === created[1]);
    assert.equal(c.impressions, 40);
    assert.equal(c.clicks, 3);
    expectStatus(await owner.get("/api/ads?days=365"), 400);
  });

  await step("ads: placements are switched one by one, with a reason, and audited", async () => {
    expectStatus(await put("/api/ads/placements/chats", { enabled: true, spacing: 6, reason }), 400);
    expectStatus(await put("/api/ads/placements/feed", { enabled: true, spacing: 2, reason }), 400);
    expectStatus(await put("/api/ads/placements/feed", { enabled: true, spacing: 6 }), 400);
    expectStatus(await put("/api/ads/placements/feed", { enabled: true, spacing: 8, reason }), 200);
    const rows = await sql`select key, enabled, spacing from public.ad_placements order by key`;
    assert.deepEqual(rows.map((p) => `${p.key}:${p.enabled}:${p.spacing}`), ["feed:true:8", "friends:false:8", "search:false:8", "videos:false:5"]);
    assert.equal(await auditCount("ads.placement_enabled", "feed"), 1);
    expectStatus(await put("/api/ads/placements/feed", { enabled: false, spacing: 6, reason }), 200);
    assert.equal(await auditCount("ads.placement_disabled", "feed"), 1);
  });

  await sql`delete from public.ad_campaigns where id in ${sql(created)}`;
}
