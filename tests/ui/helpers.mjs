// Shared helpers for the browser tests.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { expect } from "@playwright/test";
import { loadEnv, dataDir } from "../../scripts/lib/env.mjs";

loadEnv();

export const run = crypto.randomBytes(3).toString("hex");

/** A random client address, so local sign-up limits (per address) don't pile up across runs. */
export const randomIp = () => `10.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}`;

export const birth = (years) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  d.setDate(d.getDate() - 40);
  return d.toISOString().slice(0, 10);
};

export function newPerson(label, years = 27) {
  return {
    label,
    email: `ui-${label}-${run}@e2e.together.test`,
    nickname: `ui_${label}_${run}`.slice(0, 24),
    displayName: `UI ${label[0].toUpperCase()}${label.slice(1)}`,
    password: `Tg!${crypto.randomBytes(6).toString("hex")}9`,
    birthDate: birth(years),
  };
}

/** The newest verification code e-mailed (to the outbox) for this address. */
export function mailCode(email) {
  const dir = path.join(dataDir(process.env), "outbox");
  const safe = email.replace(/[^a-z0-9@._-]/gi, "_");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.includes(safe)).sort() : [];
  for (const f of files.reverse()) {
    const m = fs.readFileSync(path.join(dir, f), "utf8").match(/>(\d{6})<\/p>/);
    if (m) return m[1];
  }
  throw new Error(`no verification e-mail for ${email}`);
}

/** Calls the API with the browser context's cookies (same session as its pages). */
export async function api(context, baseURL, method, url, body) {
  const r = await context.request.fetch(baseURL + url, {
    method,
    headers: { Origin: baseURL, "Content-Type": "application/json" },
    data: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await r.json();
  } catch {
    /* not JSON */
  }
  return { status: r.status(), body: json };
}

/** Signs a person up through the API in this context (fast path for tests that aren't about sign-up). */
export async function signUpApi(context, baseURL, p, { onboard = true, verify = false } = {}) {
  let r = await api(context, baseURL, "POST", "/api/auth/signup", {
    displayName: p.displayName, nickname: p.nickname, email: p.email, password: p.password, passwordConfirm: p.password,
    birthDate: p.birthDate, residenceCountry: "DE", acceptTerms: true, acceptPrivacy: true,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  p.id = r.body.userId;
  if (verify) {
    r = await api(context, baseURL, "POST", "/api/auth/verify-email/code", { code: mailCode(p.email) });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
  if (onboard) {
    r = await api(context, baseURL, "POST", "/api/onboarding", {
      city: "Bamberg", countryCode: "DE", languages: ["en", "de"], interests: ["football", "gaming", "music"], goals: ["find_team", "find_friends"],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
  return p;
}

/** Deletes a test member with their own session (best effort; reports failure). */
export async function deleteAccount(context, baseURL, p) {
  const r = await api(context, baseURL, "POST", "/api/account/delete", { password: p.password, confirm: "DELETE" });
  return r.status;
}

/** Collects console errors and failed same-origin requests of a page. */
export function watch(page) {
  const problems = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // Dev-server noise, not app errors.
    if (/Download the React DevTools|\[HMR\]|webpack-hmr|__nextjs|Fast Refresh/i.test(t)) return;
    // "Failed to load resource" doesn't name the URL: add it, so expected refusals can be told apart.
    const where = /Failed to load resource/.test(t) ? ` (${m.location()?.url ?? "?"})` : "";
    problems.push(`console: ${t.slice(0, 300)}${where}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.slice(0, 300)}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (r.status() >= 500 && u.origin === new URL(page.url() || r.url()).origin) problems.push(`HTTP ${r.status()} ${u.pathname}`);
  });
  return problems;
}

/** True if the page scrolls sideways (something sticks out of the viewport). */
export async function overflowsX(page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}
