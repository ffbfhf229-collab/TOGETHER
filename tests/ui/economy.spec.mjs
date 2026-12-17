// The member side of the Shop and the Feedback Center, in a real browser.
// Shop: the four areas, a new member's empty wallet, and no inventory or achievements.
// Feedback: the form refuses an empty report, then a bug report shows up as Received.
import { test, expect } from "@playwright/test";
import { deleteAccount, newPerson, randomIp, run, signUpApi, watch, overflowsX } from "./helpers.mjs";

test("Shop shows Featured, Cosmetics, Coins and Quests, and no inventory or achievements", async ({ browser, baseURL }, info) => {
  const ctx = await browser.newContext({ ...info.project.use, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const person = newPerson("shop");
  const page = await ctx.newPage();
  try {
    await signUpApi(ctx, baseURL, person, { verify: true });
    const problems = watch(page);
    await page.goto(`${baseURL}/shop`);
    for (const name of ["Featured", "Cosmetics", "Coins", "Quests"]) await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Coins", exact: true }).click();
    await expect(page).toHaveURL(/\/shop\?tab=coins$/);
    await expect(page.getByRole("heading", { name: "How you get Coins" })).toBeVisible();
    // Coins come only from the server's ledger: a new member starts with none.
    await expect(page.getByText("0 earned so far, 0 spent.")).toBeVisible();

    await page.getByRole("tab", { name: "Quests", exact: true }).click();
    await expect(page).toHaveURL(/\/shop\?tab=quests$/);
    await page.waitForLoadState("networkidle").catch(() => {});

    for (const tab of ["Featured", "Cosmetics", "Coins", "Quests"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText(/inventory|achievement/i), `${tab} mentions an inventory or achievements`).toHaveCount(0);
      expect(await overflowsX(page), `${tab} scrolls sideways`).toBe(false);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  } finally {
    if (person.id) await deleteAccount(ctx, baseURL, person);
    await ctx.close();
  }
});

test("a bug report sent from the Feedback Center is listed as Received", async ({ browser, baseURL }, info) => {
  const ctx = await browser.newContext({ ...info.project.use, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const person = newPerson("fb");
  const page = await ctx.newPage();
  const text = `Tapping save twice on the ${run} draft does nothing.`;
  try {
    await signUpApi(ctx, baseURL, person, { verify: true });
    const problems = watch(page);
    await page.goto(`${baseURL}/feedback`);
    await expect(page.getByRole("heading", { name: "Feedback Center" })).toBeVisible();
    const history = page.getByRole("region", { name: "Your feedback so far" });
    await expect(history.getByText(/Nothing yet/)).toBeVisible();

    // Nothing is sent without a category and a description.
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByText("Choose what it's about.")).toBeVisible();
    await expect(page.getByText("Please describe it in a few words (10+ characters).")).toBeVisible();

    await page.getByText("Bug report", { exact: true }).click();
    await expect(page.getByRole("radio", { name: /Bug report/ })).toBeChecked();
    await page.getByLabel("What happened, or what would you like?").fill(text);
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByRole("heading", { name: /Thank you, we.ve got it/ })).toBeVisible();

    const entry = history.getByRole("button", { name: new RegExp(run) });
    await expect(entry).toContainText("Received · Bug report");
    await entry.click();
    await expect(entry).toHaveAttribute("aria-expanded", "true");
    expect(await overflowsX(page), "/feedback scrolls sideways").toBe(false);
    expect(problems, problems.join("\n")).toEqual([]);
  } finally {
    if (person.id) await deleteAccount(ctx, baseURL, person);
    await ctx.close();
  }
});
