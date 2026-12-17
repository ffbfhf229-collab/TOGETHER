// The main member journey in the browser: sign up → verify with the e-mailed
// code → onboarding → Discover and search → join an activity, see the team,
// leave, apply again. Uses throw-away members that are deleted at the end.
import { test, expect } from "@playwright/test";
import { api, deleteAccount, mailCode, newPerson, randomIp, signUpApi, watch, run } from "./helpers.mjs";

test.describe.configure({ mode: "serial" });

const me = newPerson("mia");
const host = newPerson("hank", 31);
let ctx; // the member's browser session, shared by the tests below
let page;
let hostCtx;
let activityId;
const title = `UI kickabout ${run}`;

test.beforeAll(async ({ browser, baseURL }) => {
  ctx = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  page = await ctx.newPage();
  // The host and their activity exist before the member arrives.
  hostCtx = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  await signUpApi(hostCtx, baseURL, host);
  const when = new Date(Date.now() + 3 * 86_400_000);
  when.setHours(18, 0, 0, 0);
  const r = await api(hostCtx, baseURL, "POST", "/api/posts", {
    type: "event_participants", title, body: "Casual five-a-side, all levels welcome. Bring water.", activity: "Football",
    spots: 3, categoryId: "football", city: "Bamberg", eventAt: when.toISOString(),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  activityId = r.body.id;
});

test.afterAll(async ({ baseURL }) => {
  const results = [];
  if (ctx && me.id) results.push(await deleteAccount(ctx, baseURL, me));
  if (hostCtx && host.id) results.push(await deleteAccount(hostCtx, baseURL, host));
  await ctx?.close();
  await hostCtx?.close();
  expect(results.every((s) => s === 200), `account cleanup: ${results}`).toBe(true);
});

test("sign up with name and password confirmation, verify with the e-mailed code", async ({ baseURL }) => {
  const problems = watch(page);
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill(me.displayName);
  await page.getByLabel("Nickname").fill(me.nickname);
  await page.getByLabel("E-mail").fill(me.email);
  await page.getByLabel("Password", { exact: true }).fill(me.password);
  await page.getByLabel("Confirm password").fill(me.password);
  await expect(page.getByLabel("Passwords match")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Date of birth").fill(me.birthDate);
  await page.getByLabel("Where do you live?").selectOption("DE");
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("checkbox").nth(0).check();
  await page.getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/verify-email/);
  await expect(page.getByRole("heading", { name: /Check your inbox|Verify your e-mail/ })).toBeVisible();
  // Honest when mail isn't configured (the test server has no mail provider).
  await expect(page.getByText("E-mail isn't set up on this server yet")).toBeVisible();
  const code = mailCode(me.email);
  const me1 = await api(ctx, baseURL, "GET", "/api/auth/me");
  me.id = me1.body.user.id;
  expect(me1.body.user.emailVerified).toBe(false);

  const box = page.locator('input[autocomplete="one-time-code"]');
  const wrong = code === "000000" ? "111111" : "000000";
  await box.fill(wrong);
  await expect(page.locator("#verify-code-error")).toContainText("4 tries left");
  await box.fill(code);
  await expect(page.getByRole("heading", { name: "Your e-mail is verified" })).toBeVisible();
  const me2 = await api(ctx, baseURL, "GET", "/api/auth/me");
  expect(me2.body.user.emailVerified).toBe(true);
  expect(problems.filter((p) => !p.includes("/api/auth/verify-email/code"))).toEqual([]);
  await page.getByRole("link", { name: "Continue: set up your profile" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
});

test("onboarding: welcome → interests → goal → place → picked for you → profile, then the first stop", async ({ baseURL }) => {
  // Welcome
  await expect(page.getByRole("heading", { name: new RegExp(`Welcome to TOGETHER, ${me.displayName.split(" ")[0]}`) })).toBeVisible();
  await expect(page.getByText("Step 1 of 6")).toBeVisible();
  await page.getByRole("button", { name: /Let's start/ }).click();
  // Interests
  for (const name of ["Football", "Gaming", "Music"]) await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  // Goal: continuing without one is refused
  await page.getByRole("button", { name: /Continue/ }).click();
  // One copy per breakpoint (an alert under the buttons on phones, the hint line on wider screens).
  await expect(page.getByText("Pick at least one").filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: /Find activities/ }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  // Place: saved when leaving this step
  // Cities come from a real list: type, then pick the match.
  await page.getByLabel("Country").selectOption("DE");
  await page.getByLabel("City").fill("Bamberg");
  await page.getByRole("option", { name: /^Bamberg/ }).first().click();
  await page.getByRole("button", { name: /Continue/ }).click();
  // Picked for you: real matches or an honest empty state, never placeholders
  await expect(page.getByRole("heading", { name: "Picked for you" })).toBeVisible();
  await expect(page.getByText(/No matches yet|Communities|People you may get along with|Clubs|Coming up/).first()).toBeVisible();
  await page.getByRole("button", { name: /Continue/ }).click();
  // Profile (optional), then the first stop for the goal
  await page.getByLabel("About you").fill("Here for five-a-side and board games.");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page).toHaveURL(/\/activities/);
  const profile = await api(ctx, baseURL, "GET", "/api/profile/me");
  expect(profile.status).toBe(200);
  expect(JSON.stringify(profile.body)).toContain("five-a-side");
});

test("Discover hub and unified search find the activity", async () => {
  await page.goto("/discover");
  await expect(page.getByRole("heading", { name: /Your people are out there/ })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: /Activities/ })).toBeVisible();
  await page.getByRole("button", { name: "Search TOGETHER", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Search" });
  await dialog.getByRole("searchbox", { name: "Search TOGETHER" }).fill(`kickabout ${run}`);
  await expect(dialog.getByRole("heading", { name: "Activities" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await dialog.getByRole("button", { name: "Activities", exact: true }).click();
  await expect(dialog.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("activities: find it, apply, get accepted, see the team chat, leave, apply again", async ({ baseURL }) => {
  await page.goto("/activities");
  await page.getByLabel("Search activities").fill(run);
  const card = page.locator("article, li, div").filter({ hasText: title }).filter({ has: page.getByRole("button", { name: "Apply to join" }) }).last();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Apply to join" }).click();
  const modal = page.getByRole("dialog", { name: "Apply to join" });
  await modal.getByLabel("Message").fill("Hi! I can play any position.");
  await modal.getByRole("button", { name: "Send application" }).click();
  await expect(page.getByText("Applied · waiting").first()).toBeVisible();

  // The host accepts.
  const apps = await api(hostCtx, baseURL, "GET", `/api/posts/${activityId}/applications`);
  const appId = apps.body.items.find((a) => (a.applicant?.nickname ?? a.user?.nickname ?? a.nickname) === me.nickname)?.id ?? apps.body.items[0]?.id;
  const ok = await api(hostCtx, baseURL, "PATCH", `/api/applications/${appId}`, { action: "accept" });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);

  await page.goto(`/post/${activityId}`);
  await expect(page.getByRole("link", { name: /Team chat/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Leave", exact: true }).first().click();
  const confirm = page.getByRole("dialog", { name: /Leave this activity/ });
  await confirm.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(page.getByRole("button", { name: "Apply again" }).first()).toBeVisible();
  const post = await api(hostCtx, baseURL, "GET", `/api/posts/${activityId}`);
  expect((post.body.post ?? post.body).counts.accepted).toBe(0);
});
