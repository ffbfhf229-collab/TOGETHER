// The owner's journey through the admin in a real browser: sign-in, overview, theme,
// users, a logged platform change and sign-out. One page, steps in order.
import { test, expect } from "@playwright/test";
import { TEMP_PASSWORD } from "../harness.mjs";
import { mkdir } from "node:fs/promises";

test.describe.configure({ mode: "serial" });

/** @type {import("@playwright/test").Page} */
let page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});
test.afterAll(async () => {
  await page?.close();
});

test("pages need a signed-in owner and send you to sign-in", async () => {
  await page.goto("/users");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("login-card")).toBeVisible();
  expect(await page.content()).not.toContain(TEMP_PASSWORD);
});

test("the password can be shown and hidden", async () => {
  const input = page.locator("#password");
  await input.fill("peekaboo");
  await expect(input).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(input).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(input).toHaveAttribute("type", "password");
});

test("a wrong password is refused without revealing the right one", async () => {
  await page.locator("#password").fill("not-the-password");
  await page.getByTestId("login-submit").click();
  const error = page.getByTestId("login-error");
  await expect(error).toBeVisible();
  await expect(error).not.toContainText(TEMP_PASSWORD);
  await expect(page).toHaveURL(/\/login/);
});

test("the right password opens the overview with a greeting and real figures", async () => {
  await page.locator("#password").fill(TEMP_PASSWORD);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("overview")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), /);
  await expect(page.getByTestId("warning-temporary_password")).toBeVisible();
  await expect(page.getByTestId("stripe-balance")).toBeVisible();
  await expect(page.getByTestId("stat-users")).toContainText("3");
});

test("the theme switches to light, survives a reload and switches back", async () => {
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByTestId("theme-toggle").click();
  await expect(html).toHaveAttribute("data-theme", "light");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe("rgb(246, 247, 248)"); // --bg of the light theme
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(page.getByTestId("theme-toggle")).toHaveAttribute("aria-label", "Switch to dark theme");
  await page.getByTestId("theme-toggle").click();
  await expect(html).toHaveAttribute("data-theme", "dark");
});

test("system theme follows the OS and survives navigation and reload", async () => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("button", { name: "Use system theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-preference", "system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/users");
  await expect(page.locator("html")).toHaveAttribute("data-theme-preference", "system");
});

test("users can be searched", async () => {
  await page.getByRole("link", { name: "Users" }).first().click();
  const table = page.getByTestId("users-table");
  await expect(table).toContainText("bob_test");
  await page.getByTestId("user-search").fill("alice");
  await expect(table).toContainText("alice_test");
  await expect(table).not.toContainText("bob_test");
});

test("a platform change asks for a reason before it is saved", async () => {
  await page.getByRole("link", { name: "Platform Control" }).click();
  const flag = page.getByTestId("flag-planet");
  await expect(flag).toHaveAttribute("aria-checked", "true");
  await flag.click();
  const modal = page.getByTestId("modal-platform");
  await expect(modal).toBeVisible();
  const reason = modal.getByRole("textbox", { name: "Reason (saved in the audit log)" });
  // Empty: the browser itself refuses to submit (the field is required).
  await page.getByTestId("confirm-action").click();
  expect(await reason.evaluate((el) => el.validity.valueMissing)).toBe(true);
  // Too short: the form explains the rule.
  await reason.fill("ok");
  await page.getByTestId("confirm-action").click();
  await expect(modal).toContainText("Give a reason (at least 3 characters).");
  await expect(flag).toHaveAttribute("aria-checked", "true");
  await reason.fill("Browser test: switching the planet off");
  await page.getByTestId("confirm-action").click();
  await expect(modal).toBeHidden();
  await expect(flag).toHaveAttribute("aria-checked", "false");
});

test("plan Coin rewards and new Shop items are saved only with a reason, and items start as drafts", async () => {
  await page.goto("/coins");
  const rule = page.getByTestId("rule-plus-month");
  await expect(rule).toHaveValue("0");
  await rule.fill("120");
  await page.getByTestId("rule-plus-month-on").click();
  await page.getByTestId("rules-save").click();
  const confirm = page.getByTestId("rules-confirm");
  await expect(confirm).toContainText("120");
  await confirm.getByRole("textbox", { name: "Reason (saved in the audit log)" }).fill("Browser test: launch plan rewards");
  await page.getByTestId("confirm-action").click();
  await expect(confirm).toBeHidden();
  await page.reload();
  await expect(page.getByTestId("rule-plus-month")).toHaveValue("120");

  await page.goto("/shop");
  await page.getByTestId("item-new").click();
  const editor = page.getByTestId("item-editor");
  await expect(editor).toBeVisible();
  await page.getByTestId("item-name").fill("Browser Test Banner");
  await page.getByTestId("item-price").fill("40");
  await expect(page.getByTestId("item-save")).toBeDisabled();
  await page.getByTestId("item-reason").fill("Browser test: new banner");
  await page.getByTestId("item-save").click();
  await expect(editor).toBeHidden();
  await page.getByRole("searchbox", { name: "Search items" }).fill("Browser Test");
  const row = page.getByTestId("item-row").filter({ hasText: "Browser Test Banner" });
  await expect(row).toContainText("Draft");
});

test("command navigation, sidebar and all console pages fit every viewport", async () => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Quick navigation", exact: true }).click();
  const command = page.getByRole("dialog", { name: "Go somewhere" });
  await expect(command).toBeVisible();
  await command.getByRole("searchbox").fill("security");
  await expect(command.getByRole("link", { name: /Security & Audit Logs/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(command).toBeHidden();
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await expect(page.locator(".app")).toHaveClass(/is-collapsed/);
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const folder = "../docs/screenshots/ecosystem";
  await mkdir(folder, { recursive: true });
  for (const width of [375, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of ["/", "/users", "/clubs", "/communities", "/promotions", "/payments", "/subscriptions", "/analytics", "/notifications", "/feedback", "/coins", "/shop", "/quests", "/moderation", "/releases", "/platform", "/security", "/settings"]) {
      await page.goto(route);
      await expect(page.locator(".content")).toBeVisible();
      await expect(page.locator(".content .skeleton")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), `${route} at ${width}px`).toBe(false);
    }
    if (width === 375) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await expect(page.getByRole("dialog", { name: "Main navigation" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator(".sidebar")).toHaveAttribute("inert", "");
      await page.goto("/");
      await expect(page.getByTestId("overview")).toBeVisible();
      await page.screenshot({ path: `${folder}/admin-mobile.png` });
    }
  }
  for (const theme of ["dark", "light"]) {
    if (await page.locator("html").getAttribute("data-theme") !== theme) await page.getByTestId("theme-toggle").click();
    for (const [name, route] of [["overview", "/"], ["users", "/users"]]) {
      await page.goto(route);
      await expect(page.locator(".content .workspace-section").first()).toBeVisible();
      await expect(page.getByTestId(name === "overview" ? "overview" : "users-table")).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${folder}/admin-${name}-${theme}.png` });
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByTestId("overview")).toBeVisible();
  expect(parseFloat(await page.locator(".stat").first().evaluate((el) => getComputedStyle(el).animationDuration))).toBeLessThan(.001);
  expect(errors).toEqual([]);
});

test("signing out ends the session", async () => {
  await page.getByTestId("logout").click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});
