import { test, expect } from "@playwright/test";
import { deleteAccount, newPerson, randomIp, signUpApi } from "./helpers.mjs";

test("sound controls persist, gate previews and respect the master switch", async ({ browser, baseURL }, info) => {
  const ctx = await browser.newContext({ ...info.project.use, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  const person = newPerson("sound");
  await ctx.addInitScript(() => {
    window.__soundPlays = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.includes("/sounds/")) { window.__soundPlays.push({ src: this.src, volume: this.volume }); return Promise.resolve(); }
      return play.call(this);
    };
  });
  const page = await ctx.newPage();
  try {
    await signUpApi(ctx, baseURL, person, { verify: true });
    await page.goto(`${baseURL}/settings?tab=sounds`);
    const master = page.getByRole("switch", { name: /^Enable sounds/ });
    await expect(master).toBeChecked();
    expect(await page.evaluate(() => window.__soundPlays.length)).toBe(0);
    const slider = page.getByRole("slider", { name: "Sound volume" });
    await slider.focus(); await slider.press("End"); await slider.press("ArrowLeft");
    await expect(slider).toHaveValue("99");
    await page.getByRole("button", { name: "Preview sound", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__soundPlays.length)).toBe(1);
    expect(await page.evaluate(() => window.__soundPlays[0].volume)).toBeCloseTo(.99 * .55);
    await page.getByRole("switch", { name: /^Notification sounds/ }).click();
    await expect(page.getByRole("button", { name: "Preview notification sounds", exact: true })).toBeDisabled();
    await master.click();
    await expect(slider).toBeDisabled();
    await expect(page.getByRole("button", { name: "Preview sound", exact: true })).toBeDisabled();
    await page.reload();
    await expect(master).not.toBeChecked();
    await expect(slider).toHaveValue("99");
    await master.click();
    await expect(page.getByRole("switch", { name: /^Notification sounds/ })).not.toBeChecked();
  } finally { if (person.id) await deleteAccount(ctx, baseURL, person); await ctx.close(); }
});

test("dark defaults and the persistent System theme follows OS changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("radio", { name: "System", exact: true }).filter({ visible: true }).first().click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await page.evaluate(() => localStorage.getItem("tg-theme"))).toBe("system");
});

test("Download TOGETHER uses the captured real install prompt and has an honest fallback", async ({ page }) => {
  await page.goto("/");
  const action = page.getByRole("link", { name: "Download TOGETHER", exact: true }).first();
  await expect(action).toHaveAttribute("href", "/download");
  await page.evaluate(() => {
    window.__prompts = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.__prompts++; };
    event.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(event);
  });
  await page.getByRole("button", { name: "Download TOGETHER", exact: true }).first().click();
  expect(await page.evaluate(() => window.__prompts)).toBe(1);
  await expect(page.getByRole("link", { name: "Download TOGETHER", exact: true }).first()).toHaveAttribute("href", "/download");
});
