// Visual QA artifacts contain only isolated test accounts, never production data.
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { api, deleteAccount, newPerson, randomIp, signUpApi } from "./ui/helpers.mjs";
const baseURL = "http://127.0.0.1:3198";
if (process.env.REDESIGN_QA !== "1") throw new Error("Run only against tests/redesign-server.mjs with REDESIGN_QA=1.");
const folder = "docs/screenshots/v5";
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
const page = await ctx.newPage();
const p = newPerson("design_qa");
async function settle() {
  await expect(page.getByRole("heading").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1600);
  await expect(page.getByText("Application error", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Internal Server Error", { exact: true })).toHaveCount(0);
  // Hide only the development toolbar in the QA artifact, not product content.
  await page.addStyleTag({ content: "nextjs-portal { visibility: hidden !important; }" });
}
try {
  await page.addInitScript(() => localStorage.setItem("tg-theme", "light"));
  for (const [name, path] of [["landing", "/"], ["login", "/login"]]) {
    await page.goto(baseURL + path);
    await settle();
    await page.screenshot({ path: `${folder}/${name}-desktop.png` });
  }
  await signUpApi(ctx, baseURL, p, { verify: true });
  const post = await api(ctx, baseURL, "POST", "/api/posts", { type: "text", body: "Design QA · A small reminder to make time for the things you love, and the people who love them too. What are you looking forward to this weekend?", categoryId: "music" });
  if (post.status !== 200) throw new Error(`QA post failed: ${post.status}`);
  for (const [name, path] of [["feed", "/home"], ["discover", "/discover"], ["settings", "/settings"], ["profile", `/u/${p.nickname}`], ["dashboard", "/dashboard"], ["sounds", "/settings?tab=sounds"]]) {
    await page.goto(baseURL + path);
    await settle();
    await page.screenshot({ path: `${folder}/${name}-desktop.png` });
  }
  await page.goto(baseURL + "/home");
  await settle();
  await page.getByRole("radio", { name: "Dark", exact: true }).filter({ visible: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.addInitScript(() => localStorage.setItem("tg-theme", "dark"));
  await settle();
  await page.screenshot({ path: `${folder}/feed-dark.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL + "/home");
  await settle();
  await page.screenshot({ path: `${folder}/feed-mobile.png` });
  await page.goto(baseURL + "/discover");
  await settle();
  await page.screenshot({ path: `${folder}/discover-mobile.png` });
  const performance = await page.evaluate(async () => {
    const gaps = []; let previous;
    for (let frame = 0; frame < 120; frame++) {
      const now = await new Promise(resolve => requestAnimationFrame(resolve));
      if (previous !== undefined) gaps.push(now - previous);
      previous = now;
      window.scrollTo(0, frame < 60 ? frame * 6 : (120 - frame) * 6);
    }
    gaps.sort((a, b) => a - b);
    const navigation = performance.getEntriesByType("navigation")[0];
    return { environment: "Local development server; headless Edge at 390px, warm discovery route; not a production benchmark", frames: gaps.length, medianFrameMs: gaps[Math.floor(gaps.length / 2)], p95FrameMs: gaps[Math.floor(gaps.length * .95)], framesOver34Ms: gaps.filter(n => n > 34).length, domContentLoadedMs: navigation.domContentLoadedEventEnd, scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
  });
  await writeFile(`${folder}/performance-smoke.json`, JSON.stringify(performance, null, 2));
  console.log(`Saved QA screenshots in ${folder}`);
} finally { if (p.id) await deleteAccount(ctx, baseURL, p); await browser.close(); }
