// The main screens fit every common screen, from a 320 px phone to a 2560 px
// monitor: nothing scrolls sideways, and on touch screens every control is big
// enough to hit. Browser emulation only: this is not a physical-device test.
import { test, expect } from "@playwright/test";
import { deleteAccount, newPerson, randomIp, signUpApi, watch } from "./helpers.mjs";

test.describe.configure({ mode: "serial" });

const PHONES = [320, 360, 375, 390, 414, 430].map((w) => ({ name: `phone ${w}`, width: w, height: 800, touch: true }));
const TABLETS = [
  { name: "tablet 768×1024", width: 768, height: 1024, touch: true },
  { name: "tablet 820×1180", width: 820, height: 1180, touch: true },
  { name: "tablet 1024×1366", width: 1024, height: 1366, touch: true },
];
const DESKTOPS = [1280, 1440, 1600, 1920, 2560].map((w) => ({ name: `desktop ${w}`, width: w, height: 900, touch: false }));

const ROUTES = ["/home", "/questions", "/shop", "/shop?tab=cosmetics", "/settings?tab=feed", "/chats", "/discover", "/notifications", "/create?type=video", "/communities", "/friends", "/premium", "PROFILE"];

/** Controls smaller than 24 px either way (WCAG 2.5.8): too small to tap reliably. Text links inside a sentence don't count. */
const tinyTargets = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("button, a[href], [role=switch], [role=tab], input:not([type=hidden]), select, summary")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1 || r.right < 0 || r.left > innerWidth) return false; // also the screen-reader-only skip link
        if (e.closest("[aria-hidden=true], [inert]") || getComputedStyle(e).visibility === "hidden") return false;
        if (e.tagName === "A" && getComputedStyle(e).display === "inline" && e.parentElement?.closest("p")) return false;
        return r.width < 24 || r.height < 24;
      })
      .map((e) => `${(e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)}`),
  );

let state;
let person;
let setup;

test.beforeAll(async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "Sizes are set per test; one project is enough.");
  person = newPerson("rs");
  setup = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": randomIp() } });
  await signUpApi(setup, baseURL, person, { verify: true });
  state = await setup.storageState();
});

test.afterAll(async ({ baseURL }) => {
  if (!setup) return;
  const status = person?.id ? await deleteAccount(setup, baseURL, person) : 200;
  await setup.close();
  expect(status).toBe(200);
});

for (const size of [...PHONES, ...TABLETS, ...DESKTOPS]) {
  test(`${size.name}: main screens fit, controls are tappable`, async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop");
    const ctx = await browser.newContext({
      storageState: state,
      viewport: { width: size.width, height: size.height },
      hasTouch: size.touch,
      isMobile: size.touch && size.width < 768,
      extraHTTPHeaders: { "X-Forwarded-For": randomIp() },
    });
    const page = await ctx.newPage();
    const problems = watch(page);
    const wide = [];
    const tiny = [];
    for (const r of ROUTES) {
      const path = r === "PROFILE" ? `/u/${person.nickname}` : r;
      const res = await page.goto(path);
      expect(res?.status(), path).toBeLessThan(400);
      await page.waitForLoadState("networkidle").catch(() => {});
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 1) wide.push(`${path} +${over}px`);
      if (size.touch) for (const t of await tinyTargets(page)) tiny.push(`${path}: ${t}`);
    }
    await ctx.close();
    expect(wide, `scrolls sideways at ${size.width}px`).toEqual([]);
    expect(tiny, `controls under 24 px at ${size.width}px`).toEqual([]);
    expect(problems.filter((p) => !/favicon|ERR_ABORTED/.test(p))).toEqual([]);
  });
}
