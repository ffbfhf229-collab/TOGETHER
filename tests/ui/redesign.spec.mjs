import { test, expect } from "@playwright/test";
import postgres from "postgres";
import { adminDatabaseUrl } from "../../scripts/lib/env.mjs";
import { api, deleteAccount, newPerson, randomIp, signUpApi, overflowsX } from "./helpers.mjs";

test("public design fits phone, tablet, laptop and desktop in both themes", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((value) => localStorage.setItem("tg-theme", value), theme);
    for (const width of [375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ["/", "/login", "/signup"]) {
        await page.goto(route);
        await expect(page.locator("h1").first()).toBeVisible();
        expect(await overflowsX(page), `${theme} ${width}px ${route}`).toBe(false);
      }
    }
  }
  expect(errors).toEqual([]);
});

test("member navigation, overlays and reduced motion remain usable at every size", async ({ browser, baseURL }, info) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const member = newPerson("redesign");
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await signUpApi(ctx, baseURL, member, { verify: true });
    for (const width of [375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ["/home", "/discover", "/dashboard", "/settings", "/chats", "/notifications", `/u/${member.nickname}`]) {
        await page.goto(route);
        await expect(page.locator("#main")).toBeVisible();
        await expect(page.getByRole("heading").filter({ visible: true }).first()).toBeVisible();
        expect(await overflowsX(page), `${width}px ${route}`).toBe(false);
      }
    }
    await page.goto("/home");
    await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Create", exact: true }).filter({ visible: true }).click();
    const dialog = page.getByRole("dialog", { name: "Create", exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => localStorage.setItem("tg-motion", "full"));
    await page.reload();
    const durations = await page.locator(".feed-welcome").evaluate((el) => ({ animation: getComputedStyle(el).animationDuration, transform: getComputedStyle(el).transform }));
    expect(parseFloat(durations.animation)).toBeLessThan(.001);
    await page.screenshot({ path: info.outputPath("feed-desktop.png"), fullPage: true });
    expect(errors).toEqual([]);
  } finally { if (member.id) await deleteAccount(ctx, baseURL, member); await ctx.close(); }
});

test("console launcher rechecks roles, status, origin and audits successful access", async ({ browser, baseURL }) => {
  test.skip(process.env.REDESIGN_QA !== "1" || baseURL !== "http://127.0.0.1:3198", "Requires the isolated redesign-server database.");
  const sql = postgres(adminDatabaseUrl(process.env, "together_redesign_test"), { max: 1 });
  await sql`select set_config('app.ctx', 'cli', false)`;
  const ctx = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const p = newPerson("access");
  const page = await ctx.newPage();
  try {
    expect((await api(ctx, baseURL, "POST", "/api/admin/console")).status).toBe(401);
    await signUpApi(ctx, baseURL, p, { verify: true });
    expect((await api(ctx, baseURL, "POST", "/api/admin/console")).status).toBe(403);
    await sql`update public.users set role = 'moderator' where id = ${p.id}`;
    await page.goto("/home");
    await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
    expect((await api(ctx, baseURL, "POST", "/api/admin/console")).status).toBe(403);
    await page.goto("/admin/access");
    await expect(page.getByRole("button", { name: "Open Admin Dashboard" })).toHaveCount(0);
    await sql`update public.users set role = 'admin' where id = ${p.id}`;
    await page.goto("/home");
    await page.getByRole("link", { name: "Admin", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("button", { name: "Open Admin Dashboard" })).toBeVisible();
    await page.waitForTimeout(500);
    await page.addStyleTag({ content: "nextjs-portal { visibility: hidden !important; }" });
    await page.screenshot({ path: "docs/screenshots/premium/admin-launcher-desktop.png", animations: "disabled" });
    const badOrigin = await ctx.request.post(`${baseURL}/api/admin/console`, { headers: { Origin: "https://untrusted.example" } });
    expect(badOrigin.status()).toBe(403);
    const noOrigin = await ctx.request.post(`${baseURL}/api/admin/console`);
    expect(noOrigin.status()).toBe(403);
    const allowed = await api(ctx, baseURL, "POST", "/api/admin/console");
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ url: "http://127.0.0.1:3100/" });
    const [audit] = await sql`select count(*)::int as n from public.audit_log where actor_id = ${p.id} and action = 'admin.console.open'`;
    expect(audit.n).toBe(1);
    // Test the actual second click without needing a real owner console or session.
    // The destination is intercepted only in this browser test.
    await ctx.route("http://127.0.0.1:3100/", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Console destination</h1>" }));
    const openedTab = ctx.waitForEvent("page");
    await page.getByRole("button", { name: "Open Admin Dashboard" }).click();
    const consoleTab = await openedTab;
    await expect(consoleTab).toHaveURL("http://127.0.0.1:3100/");
    await expect(consoleTab.getByRole("heading", { name: "Console destination" })).toBeVisible();
    expect(await consoleTab.evaluate(() => window.opener)).toBeNull();
    await expect(page).toHaveURL(/\/admin\/access$/);
    await consoleTab.close();
    const [opened] = await sql`select count(*)::int as n from public.audit_log where actor_id = ${p.id} and action = 'admin.console.open'`;
    expect(opened.n).toBe(2);
    await page.goto(`${baseURL}/home`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: "Admin", exact: true }).filter({ visible: true }).click();
    await expect(page.getByRole("button", { name: "Open Admin Dashboard" })).toBeVisible();
    expect(await overflowsX(page)).toBe(false);
    await page.waitForTimeout(500);
    await page.addStyleTag({ content: "nextjs-portal { visibility: hidden !important; }" });
    await page.screenshot({ path: "docs/screenshots/premium/admin-launcher-mobile.png", animations: "disabled" });
    await sql`update public.users set status = 'suspended', suspended_until = now() + interval '1 day' where id = ${p.id}`;
    expect((await api(ctx, baseURL, "POST", "/api/admin/console")).status).toBe(403);
    await page.goto("/home");
    await expect(page.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
    await sql`update public.users set status = 'active', suspended_until = null, role = 'user' where id = ${p.id}`;
    expect((await api(ctx, baseURL, "POST", "/api/admin/console")).status).toBe(403);
  } finally {
    if (p.id) { await sql`update public.users set status = 'active', suspended_until = null, role = 'user' where id = ${p.id}`; await deleteAccount(ctx, baseURL, p); }
    await ctx.close(); await sql.end();
  }
});
