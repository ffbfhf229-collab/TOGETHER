// Every main section opens for a signed-in member, without errors, and fits the
// screen (runs on desktop and on a 375 px phone).
import { test, expect } from "@playwright/test";
import { deleteAccount, newPerson, randomIp, signUpApi, watch, overflowsX } from "./helpers.mjs";

test.describe.configure({ mode: "serial" });

const PAGES = [
  ["/home", null],
  ["/discover", /Discover/],
  ["/friends", /Friends/],
  ["/activities", /Activities/],
  ["/clubs", /Clubs/],
  ["/communities", /Communities/],
  ["/events", /Events/],
  ["/chats", /Messages|Chats/],
  ["/notifications", /Notifications/],
  ["/settings", /Settings/],
  ["/safety", /Trust & Safety/],
  ["/assistant", /TOGETHER AI/],
  ["/premium", null],
  ["/shop", /^Shop$/],
  ["/shop?tab=coins", /^Shop$/],
  ["/shop?tab=quests", /^Shop$/],
  ["/feedback", /Feedback Center/],
  ["/profile/customize", /Customize profile/],
  ["/download", null],
];

let ctx;
let page;
let person;

test.beforeAll(async ({ browser, baseURL }, info) => {
  person = newPerson(info.project.name === "mobile" ? "pm" : "pd");
  ctx = await browser.newContext({ ...info.project.use, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  page = await ctx.newPage();
  await signUpApi(ctx, baseURL, person, { verify: true });
});

test.afterAll(async ({ baseURL }) => {
  const status = person?.id ? await deleteAccount(ctx, baseURL, person) : 200;
  await ctx?.close();
  expect(status).toBe(200);
});

for (const [path, heading] of PAGES) {
  test(`${path} opens cleanly and fits the screen`, async ({}, info) => {
    const problems = watch(page);
    const res = await page.goto(path);
    expect(res?.status(), path).toBeLessThan(400);
    await expect(page).not.toHaveURL(/\/login|\/onboarding|\/verify-email/);
    // The page title is always there for assistive tech. On wide screens a page with its own
    // lead section keeps that title screen-reader-only, so what must be on screen is a heading.
    if (heading) await expect(page.getByRole("heading", { name: heading }).first()).toBeAttached();
    await expect(page.getByRole("heading").filter({ visible: true }).first()).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => {});
    expect(await overflowsX(page), `${path} scrolls sideways`).toBe(false);
    if (info.project.name === "mobile" && path !== "/download") {
      // The phone dock: five destinations, always reachable.
      const dock = page.getByRole("navigation").filter({ has: page.getByRole("link", { name: /Messages/ }) }).last();
      await expect(dock).toBeVisible();
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
}

test("TOGETHER AI: ask, watch the answer stream in, no errors, fits the screen", async () => {
  const problems = watch(page);
  await page.goto("/assistant");
  // The provider label comes from the client fetch: wait for hydration before typing.
  await expect(page.getByText("Built-in guide · no external AI connected", { exact: true })).toBeVisible();
  const box = page.getByPlaceholder(/Ask about clubs/);
  await box.fill("What is TOGETHER Planet?");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
  await box.press("Enter");
  const log = page.locator("[aria-live=polite][aria-busy]");
  await expect(log.getByText("What is TOGETHER Planet?")).toBeVisible();
  await expect(log.locator(".rounded-bl-md").first()).toBeVisible({ timeout: 20_000 });
  await expect(log).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await expect(log.getByRole("alert")).toHaveCount(0);
  expect((await log.locator(".rounded-bl-md").first().innerText()).length).toBeGreaterThan(40);
  expect(await overflowsX(page), "/assistant scrolls sideways").toBe(false);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("/profile opens the member's own profile with their name", async () => {
  await page.goto("/profile");
  await expect(page).toHaveURL(new RegExp(`/u/${person.nickname}`));
  await expect(page.getByText(person.displayName).first()).toBeVisible();
  expect(await overflowsX(page)).toBe(false);
});
