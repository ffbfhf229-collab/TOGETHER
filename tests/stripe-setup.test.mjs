// scripts/stripe-setup.mjs against a local fake Stripe: it must connect the
// owner's two Products, find their Prices, never create a Product and never
// invent a Price. Uses a scratch env file; .env.local and real Stripe are not touched.
// Run: node tests/stripe-setup.test.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeStripe } from "./support/fake-stripe.mjs";
import { parseEnv } from "../scripts/lib/env.mjs";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PREMIUM = "prod_VpP9YJqJHnrvP9";
const CLUB = "prod_VpP9IYrhvi4Gli";
const results = { pass: 0, fail: 0 };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "together-stripe-setup-"));

async function step(name, fn) {
  try {
    await fn();
    results.pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (e) {
    results.fail++;
    console.log(`  \x1b[31m✗\x1b[0m ${name}\n      ${e.message}`);
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};

const fake = await startFakeStripe();
const product = (id, name, active = true) => fake.products.set(id, { id, object: "product", name, active });
const price = (id, productId, interval, cents, extra = {}) =>
  fake.prices.set(id, { id, object: "price", active: true, type: "recurring", currency: "eur", unit_amount: cents, product: productId, recurring: { interval, interval_count: 1 }, ...extra });
function reset() {
  fake.products.clear();
  fake.prices.clear();
  fake.created.length = 0;
}

let n = 0;
async function run(args = [], { key = "sk_test_fake_setup_key", env = {} } = {}) {
  const file = path.join(tmp, `env-${++n}`);
  fs.writeFileSync(file, "# scratch\n");
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(STRIPE_|PREMIUM_|CLUB_|APP_URL$)/.test(k)));
  // Async on purpose: the fake Stripe API runs in this process and must keep answering.
  const child = spawn(process.execPath, ["scripts/stripe-setup.mjs", ...args], {
    cwd: APP_DIR,
    env: { ...clean, NODE_ENV: "test", STRIPE_SETUP_ENV_FILE: file, STRIPE_API_BASE: fake.base, STRIPE_SECRET_KEY: key, ...env },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  const timer = setTimeout(() => child.kill(), 30_000);
  const code = await new Promise((resolve) => child.on("close", resolve));
  clearTimeout(timer);
  return { code, out: out.replace(/\x1b\[[0-9;]*m/g, ""), saved: parseEnv(fs.readFileSync(file, "utf8")) };
}

console.log("Stripe setup script");
try {
  await step("connects the two given Products and their Prices; creates nothing", async () => {
    reset();
    product(PREMIUM, "TOGETHER PREMIUM");
    product(CLUB, "TOGETHER CLUB");
    price("price_p_m", PREMIUM, "month", 299);
    price("price_p_y", PREMIUM, "year", 2990);
    price("price_c_m", CLUB, "month", 999);
    price("price_other", "prod_unrelated", "month", 299);
    const r = await run();
    assert(r.code === 0, r.out);
    const s = r.saved;
    assert(s.STRIPE_PRODUCT_PREMIUM === PREMIUM && s.STRIPE_PRODUCT_CLUB === CLUB, JSON.stringify(s));
    assert(s.STRIPE_PRICE_PREMIUM_MONTHLY === "price_p_m" && s.STRIPE_PRICE_PREMIUM_YEARLY === "price_p_y" && s.STRIPE_PRICE_CLUB_MONTHLY === "price_c_m", JSON.stringify(s));
    assert(!("STRIPE_PRICE_CLUB_YEARLY" in s), "a Club yearly Price was invented");
    assert(fake.created.length === 0, `created ${JSON.stringify(fake.created)}`);
  });
  await step("a missing Price is reported and left empty, never invented", async () => {
    reset();
    product(PREMIUM, "TOGETHER PREMIUM");
    product(CLUB, "TOGETHER CLUB");
    price("price_p_m", PREMIUM, "month", 299);
    const r = await run();
    assert(r.code === 0, r.out);
    assert(!("STRIPE_PRICE_PREMIUM_YEARLY" in r.saved) && !("STRIPE_PRICE_CLUB_MONTHLY" in r.saved), JSON.stringify(r.saved));
    assert(/TOGETHER CLUB: no active monthly EUR Price/.test(r.out), r.out);
    assert(fake.created.length === 0, "created something without --create-missing");
  });
  await step("--create-missing adds only monthly Prices on the given Products; yearly needs an amount", async () => {
    reset();
    product(PREMIUM, "TOGETHER PREMIUM");
    product(CLUB, "TOGETHER CLUB");
    let r = await run(["--create-missing"]);
    assert(r.code === 0, r.out);
    assert(fake.created.every((c) => c.type === "price") && fake.created.length === 2, JSON.stringify(fake.created));
    const byProduct = Object.fromEntries(fake.created.map((c) => [c.form.product, c.form]));
    assert(byProduct[PREMIUM].unit_amount === "299" && byProduct[PREMIUM]["recurring[interval]"] === "month", JSON.stringify(byProduct[PREMIUM]));
    assert(byProduct[CLUB].unit_amount === "999", JSON.stringify(byProduct[CLUB]));
    assert(r.saved.STRIPE_PRICE_PREMIUM_MONTHLY && !("STRIPE_PRICE_PREMIUM_YEARLY" in r.saved), JSON.stringify(r.saved));
    r = await run(["--create-missing", "--premium-yearly=2990"]);
    assert(r.code === 0, r.out);
    assert(fake.created.length === 3 && fake.created[2].form.unit_amount === "2990" && fake.created[2].form["recurring[interval]"] === "year", JSON.stringify(fake.created.at(-1)));
    const yearly = fake.prices.get(r.saved.STRIPE_PRICE_PREMIUM_YEARLY);
    assert(yearly?.product === PREMIUM && yearly.unit_amount === 2990 && yearly.recurring.interval === "year", JSON.stringify(r.saved));
  });
  await step("a Product missing in this mode is reported (exit 1) and never created", async () => {
    reset();
    product(CLUB, "TOGETHER CLUB");
    price("price_c_m", CLUB, "month", 999);
    const r = await run(["--create-missing"]);
    assert(r.code === 1, `exit ${r.code}`);
    assert(/Product prod_VpP9YJqJHnrvP9 doesn't exist in this Stripe account in test mode/.test(r.out), r.out);
    assert(!fake.created.some((c) => c.type === "product"), "a Product was created");
    assert(r.saved.STRIPE_PRICE_CLUB_MONTHLY === "price_c_m" && !("STRIPE_PRODUCT_PREMIUM" in r.saved), JSON.stringify(r.saved));
  });
  await step("several matching Prices: no guess; an explicit choice is used", async () => {
    reset();
    product(PREMIUM, "TOGETHER PREMIUM");
    product(CLUB, "TOGETHER CLUB");
    price("price_c_m", CLUB, "month", 999);
    price("price_p_a", PREMIUM, "month", 349);
    price("price_p_b", PREMIUM, "month", 399);
    let r = await run();
    assert(r.code === 1 && !("STRIPE_PRICE_PREMIUM_MONTHLY" in r.saved), r.out);
    assert(/several active monthly EUR Prices/.test(r.out), r.out);
    r = await run(["--premium-monthly-price=price_p_b"]);
    assert(r.code === 0 && r.saved.STRIPE_PRICE_PREMIUM_MONTHLY === "price_p_b", r.out);
  });
  await step("swapped Product ids are flagged", async () => {
    reset();
    product(PREMIUM, "TOGETHER CLUB");
    product(CLUB, "TOGETHER PREMIUM");
    const r = await run();
    assert(/Check that the Premium and Club ids aren't swapped/.test(r.out), r.out);
  });
  await step("a live key may read, but changes need --live", async () => {
    reset();
    product(PREMIUM, "TOGETHER PREMIUM");
    product(CLUB, "TOGETHER CLUB");
    let r = await run(["--create-missing"], { key: "sk_live_fake_setup_key" });
    assert(r.code === 1 && /LIVE key and you asked for changes/.test(r.out), r.out);
    assert(fake.created.length === 0, "created with a live key without --live");
    r = await run([], { key: "sk_live_fake_setup_key" });
    assert(r.code === 0, r.out);
  });
  await step("Product ids can be overridden through the environment", async () => {
    reset();
    product("prod_test_premium", "TOGETHER PREMIUM (test)");
    product("prod_test_club", "TOGETHER CLUB (test)");
    price("price_tp", "prod_test_premium", "month", 299);
    const r = await run([], { env: { STRIPE_PRODUCT_PREMIUM: "prod_test_premium", STRIPE_PRODUCT_CLUB: "prod_test_club" } });
    assert(r.code === 0 && r.saved.STRIPE_PRODUCT_PREMIUM === "prod_test_premium" && r.saved.STRIPE_PRICE_PREMIUM_MONTHLY === "price_tp", r.out);
  });
} finally {
  await fake.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${results.pass} passed, ${results.fail} failed`);
process.exit(results.fail ? 1 : 0);
