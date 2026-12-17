// Public pages, the installable app (PWA) and the sign-in forms.
import { test, expect } from "@playwright/test";
import { randomIp, watch, overflowsX } from "./helpers.mjs";

test.use({ extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });

test("landing page: headline, sign-up and app links, no errors", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator('a[href="/signup"]').first()).toBeVisible();
  await expect(page.locator('a[href="/download"]').first()).toBeAttached();
  expect(await overflowsX(page)).toBe(false);
  expect(problems).toEqual([]);
});

test("download page: install steps per device, no fake store links", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/download");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("right on your home screen");
  await expect(page.getByRole("heading", { name: "How to install" })).toBeVisible();
  // Every device has its own steps.
  await page.getByRole("tab", { name: "iPhone & iPad" }).click();
  await expect(page.getByText("Add to Home Screen").first()).toBeVisible();
  await page.getByRole("tab", { name: "Android" }).click();
  await expect(page.getByText("Install TOGETHER on Android")).toBeVisible();
  await page.getByRole("tab", { name: "Computer" }).click();
  await expect(page.getByRole("heading", { name: /on your computer|Dock|Chrome, Edge or Safari|from your browser/i })).toBeVisible();
  // Honest about the stores: no links to them.
  await expect(page.getByText("planned but not published yet")).toBeVisible();
  expect(await page.locator('a[href*="apps.apple.com"], a[href*="play.google.com"]').count()).toBe(0);
  expect(problems).toEqual([]);
});

test("download page: a desktop installer is offered only when a real build exists", async ({ page, request }) => {
  const problems = watch(page);
  const releases = await (await request.get("/api/releases")).json();
  await page.goto("/download");
  await page.getByRole("tab", { name: "Computer" }).click();
  if (releases.windows) {
    // This browser reports Windows: the installer is the main button, and the file is really there.
    const link = page.getByRole("link", { name: "Download for Windows" }).first();
    await expect(link).toHaveAttribute("href", releases.windows.url);
    const head = await request.head(releases.windows.url);
    expect(head.status()).toBe(200);
    expect(Number(head.headers()["content-length"])).toBe(releases.windows.size);
    if (!releases.windows.signed) await expect(page.getByText("isn't code-signed yet")).toBeVisible();
  } else {
    await expect(page.getByText("There's no Windows download yet")).toBeVisible();
    expect(await page.locator('a[href^="/downloads/"]').count()).toBe(0);
  }
  if (!releases.macArm64 && !releases.macX64) await expect(page.getByText("There's no Mac download yet")).toBeVisible();
  expect(problems).toEqual([]);
});

test("a newer deploy is announced with a reload button", async ({ page }) => {
  await page.route("**/api/version", (route) => route.fulfill({ json: { build: "a-newer-build" } }));
  await page.goto("/download");
  const bar = page.getByText("A new version of TOGETHER is available.");
  // The check runs when the page comes back online (and every half hour).
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(bar).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(bar).toBeHidden();
});

test("installable: manifest, icons, service worker and offline page are served", async ({ page, request }) => {
  await page.goto("/download");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const m = await (await request.get(href)).json();
  expect(m.name).toBe("TOGETHER");
  expect(m.display).toBe("standalone");
  expect(m.start_url).toBe("/home");
  const sizes = m.icons.map((i) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  for (const icon of m.icons) {
    const r = await request.get(icon.src);
    expect(r.status(), icon.src).toBe(200);
  }
  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["content-type"]).toContain("javascript");
  expect((await request.get("/offline.html")).status()).toBe(200);
});

test("sign-up form: the password confirmation must match", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill("Mismatch Test");
  await page.getByLabel("Nickname").fill("mismatch_test");
  await page.getByLabel("E-mail").fill("mismatch@e2e.together.test");
  await page.getByLabel("Password", { exact: true }).fill("Correct-horse-9");
  await page.getByLabel("Confirm password").fill("Correct-horse-8");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("The passwords don't match")).toBeVisible();
  // Nothing was created: still on the first step.
  await expect(page.getByLabel("Confirm password")).toBeVisible();
});

test("sign-in form: wrong details give a clear error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(`nobody-${Date.now()}@e2e.together.test`);
  await page.getByLabel("Password", { exact: true }).fill("Not-the-password-1");
  await page.getByRole("button", { name: /^(sign in|log in)$/i }).click();
  await expect(page.getByRole("alert").or(page.getByText(/wrong|incorrect|doesn't match|invalid/i)).first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("private pages send signed-out visitors to sign in", async ({ page }) => {
  await page.goto("/discover?q=chess");
  // …and back to the page they opened afterwards.
  await expect(page).toHaveURL(/\/login\?next=%2Fdiscover%3Fq%3Dchess$/);
});
