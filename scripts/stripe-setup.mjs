#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// Connects TOGETHER to its two Stripe Products and finds their Prices, then
// writes the ids to 04_APP/.env.local:
//
//   TOGETHER PREMIUM  STRIPE_PRODUCT_PREMIUM (default prod_VpP9YJqJHnrvP9)
//                     €2.99 / month → STRIPE_PRICE_PREMIUM_MONTHLY
//                     yearly        → STRIPE_PRICE_PREMIUM_YEARLY
//   TOGETHER CLUB     STRIPE_PRODUCT_CLUB (default prod_VpP9IYrhvi4Gli)
//                     €9.99 / month → STRIPE_PRICE_CLUB_MONTHLY
//                     yearly        → STRIPE_PRICE_CLUB_YEARLY
//
// It never creates or changes a Product. By default it only READS: it lists
// each Product's active recurring EUR Prices and picks the monthly and yearly
// one. A missing Price is reported and left empty (paid checkout for it stays
// off). FREE needs nothing in Stripe. The earlier Plus and Master products are
// not touched: existing subscribers keep them.
//
// Usage:  npm run stripe:setup                      read-only: find the Prices, save their ids
//         npm run stripe:setup -- --create-missing  also create a missing MONTHLY Price
//                                                   (€2.99 / €9.99, or PREMIUM_PRICE_MONTHLY_CENTS /
//                                                   CLUB_PRICE_MONTHLY_CENTS) on the existing Product
//         npm run stripe:setup -- --create-missing --premium-yearly=2990 [--club-yearly=9990]
//                                                   also create a missing YEARLY Price with that amount
//                                                   (cents; or PREMIUM_PRICE_YEARLY_CENTS / CLUB_PRICE_YEARLY_CENTS)
//         npm run stripe:setup -- --premium-monthly-price=price_… (and --premium-yearly-price,
//                                                   --club-monthly-price, --club-yearly-price) pick a Price
//                                                   yourself when a Product has several
//         npm run stripe:setup -- --webhook         also register APP_URL/api/stripe/webhook
//                                                   (needs a public https APP_URL)
//         --live                                    required for any CHANGE with a live key (sk_live_…);
//                                                   reading works with either key
//
// Product ids exist in one mode only: live Products are invisible to a test key
// and the other way round. Nothing here charges anyone. At the end the ids are
// listed for Render → Environment; they are identifiers, not secrets.
// ─────────────────────────────────────────────────────────────────────────────
import Stripe from "stripe";
import { ENV_FILE as APP_ENV_FILE, readEnvFile, setEnvValues, log, color } from "./lib/env.mjs";

// Tests point the script at a scratch env file and a local fake Stripe API (never in production).
const testing = process.env.NODE_ENV !== "production" && Boolean(process.env.STRIPE_SETUP_ENV_FILE);
const ENV_FILE = testing ? process.env.STRIPE_SETUP_ENV_FILE : APP_ENV_FILE;
function loadEnv() {
  const values = readEnvFile(ENV_FILE);
  if (!values) return null;
  for (const [k, v] of Object.entries(values)) if (process.env[k] === undefined || process.env[k] === "") process.env[k] = v;
  return values;
}
const testApi = testing && process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;

const arg = (name) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : "";
};
const cents = (raw, fallback) => {
  const n = Number(String(raw ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const env = loadEnv();
const PLANS = [
  {
    key: "premium",
    name: "TOGETHER PREMIUM",
    productEnv: "STRIPE_PRODUCT_PREMIUM",
    productId: process.env.STRIPE_PRODUCT_PREMIUM || "prod_VpP9YJqJHnrvP9",
    prices: [
      { interval: "month", env: "STRIPE_PRICE_PREMIUM_MONTHLY", pick: arg("premium-monthly-price"), cents: cents(process.env.PREMIUM_PRICE_MONTHLY_CENTS, 299) },
      { interval: "year", env: "STRIPE_PRICE_PREMIUM_YEARLY", pick: arg("premium-yearly-price"), cents: cents(arg("premium-yearly") || process.env.PREMIUM_PRICE_YEARLY_CENTS, null) },
    ],
  },
  {
    key: "club",
    name: "TOGETHER CLUB",
    productEnv: "STRIPE_PRODUCT_CLUB",
    productId: process.env.STRIPE_PRODUCT_CLUB || "prod_VpP9IYrhvi4Gli",
    prices: [
      { interval: "month", env: "STRIPE_PRICE_CLUB_MONTHLY", pick: arg("club-monthly-price"), cents: cents(process.env.CLUB_PRICE_MONTHLY_CENTS, 999) },
      { interval: "year", env: "STRIPE_PRICE_CLUB_YEARLY", pick: arg("club-yearly-price"), cents: cents(arg("club-yearly") || process.env.CLUB_PRICE_YEARLY_CENTS, null) },
    ],
  },
];
const CREATE = process.argv.includes("--create-missing");

const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "charge.refunded",
  "refund.created",
  "refund.updated",
];

if (!env) {
  log.fail("04_APP/.env.local not found.", "Run START_TOGETHER.bat once first; it creates the file.");
  process.exit(1);
}
const key = process.env.STRIPE_SECRET_KEY || "";
if (!/^(sk|rk)_(test|live)_/.test(key)) {
  log.fail("STRIPE_SECRET_KEY is missing in 04_APP/.env.local.", "Copy the secret key from dashboard.stripe.com → Developers → API keys (start with a test key, sk_test_…).");
  process.exit(1);
}
const live = key.includes("_live_");
const changes = CREATE || process.argv.includes("--webhook");
if (live && changes && !process.argv.includes("--live")) {
  log.fail("STRIPE_SECRET_KEY is a LIVE key and you asked for changes.", "Add --live to create Prices or the webhook in your live Stripe account on purpose,\nor run without --create-missing / --webhook to only read the Prices.");
  process.exit(1);
}
const stripe = new Stripe(key, {
  appInfo: { name: "TOGETHER setup", version: "1.0.0" },
  maxNetworkRetries: testApi ? 0 : 2,
  ...(testApi ? { protocol: "http", host: testApi.hostname, port: testApi.port } : {}),
});

console.log("");
console.log(color.bold("  ◯•  TOGETHER · Stripe setup") + "  " + (live ? color.yellow("LIVE mode") : color.dim("test mode")));
console.log("");

try {
  const found = {};
  const problems = [];
  const euro = (c) => `€${(c / 100).toFixed(2)}`;
  for (const plan of PLANS) {
    let product;
    try {
      product = await stripe.products.retrieve(plan.productId);
    } catch (e) {
      if (e?.code !== "resource_missing") throw e;
      problems.push(`${plan.name}: Product ${plan.productId} doesn't exist in this Stripe account in ${live ? "LIVE" : "test"} mode. Use the key of the mode it was created in.`);
      continue;
    }
    if (!product.active) problems.push(`${plan.name}: Product ${product.id} is archived in Stripe; reactivate it there.`);
    if (!product.name.toUpperCase().includes(plan.key.toUpperCase())) {
      log.warn(`${plan.name}: Product ${product.id} is called "${product.name}". Check that the Premium and Club ids aren't swapped.`);
    }
    found[plan.productEnv] = product.id;
    log.ok(`${plan.name}: Product ${product.id} ("${product.name}")`);

    const all = [];
    for await (const p of stripe.prices.list({ product: product.id, active: true, type: "recurring", limit: 100 })) all.push(p);
    for (const want of plan.prices) {
      const fits = (p) => p.currency === "eur" && p.recurring?.interval === want.interval && (p.recurring?.interval_count ?? 1) === 1
        && typeof p.unit_amount === "number" && p.unit_amount > 0;
      let price;
      if (want.pick) {
        price = all.find((p) => p.id === want.pick);
        if (!price || !fits(price)) {
          problems.push(`${plan.name}: ${want.pick} isn't an active ${want.interval}ly EUR Price of ${product.id}.`);
          continue;
        }
      } else {
        const candidates = all.filter(fits);
        const sameAmount = want.cents ? candidates.filter((p) => p.unit_amount === want.cents) : [];
        if (sameAmount.length === 1) price = sameAmount[0];
        else if (candidates.length === 1) price = candidates[0];
        else if (candidates.length > 1) {
          problems.push(`${plan.name}: several active ${want.interval}ly EUR Prices (${candidates.map((p) => `${p.id} ${euro(p.unit_amount)}`).join(", ")}). Choose one with --${plan.key}-${want.interval === "month" ? "monthly" : "yearly"}-price=price_…`);
          continue;
        }
      }
      if (!price && CREATE && want.cents) {
        price = await stripe.prices.create({
          product: product.id,
          currency: "eur",
          unit_amount: want.cents,
          recurring: { interval: want.interval },
          lookup_key: `together_${plan.key}_${want.interval}ly_eur`,
          tax_behavior: "inclusive",
          metadata: { together_plan: plan.key },
        });
        log.ok(`${plan.name}: created ${want.interval}ly Price ${price.id} (${euro(price.unit_amount)})`);
      }
      if (!price) {
        const how = want.cents
          ? `run again with --create-missing to create it at ${euro(want.cents)}, or create it in the Stripe Dashboard`
          : `decide the amount, then run with --create-missing --${plan.key}-yearly=<cents>, or create it in the Stripe Dashboard`;
        log.warn(`${plan.name}: no active ${want.interval}ly EUR Price on ${product.id}; ${want.env} stays empty (${how}).`);
        continue;
      }
      if (want.cents && price.unit_amount !== want.cents) {
        log.warn(`${plan.name}: the ${want.interval}ly Price ${price.id} is ${euro(price.unit_amount)}, not ${euro(want.cents)}. The app charges and shows Stripe's amount.`);
      }
      found[want.env] = price.id;
      log.ok(`${plan.name}: ${want.interval}ly Price ${price.id} (${euro(price.unit_amount)})`);
    }
  }
  for (const p of problems) log.warn(p);
  if (problems.length) process.exitCode = 1;
  setEnvValues(found, ENV_FILE);
  log.ok(`Product and price ids saved to ${color.dim("04_APP/.env.local")}`);

  if (process.argv.includes("--webhook")) {
    const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
    if (!appUrl.startsWith("https://")) {
      log.warn("Skipped the webhook: APP_URL must be a public https address. For local testing use the Stripe CLI (see below).");
    } else {
      const url = `${appUrl}/api/stripe/webhook`;
      const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
      const old = hooks.data.find((h) => h.url === url);
      if (old) {
        await stripe.webhookEndpoints.update(old.id, { enabled_events: WEBHOOK_EVENTS });
        log.ok(`Webhook ${url} already exists; events updated. Its signing secret is shown in the Stripe dashboard.`);
      } else {
        const hook = await stripe.webhookEndpoints.create({ url, enabled_events: WEBHOOK_EVENTS, description: "TOGETHER" });
        if (hook.secret) setEnvValues({ STRIPE_WEBHOOK_SECRET: hook.secret }, ENV_FILE);
        log.ok(`Webhook created for ${url}; signing secret saved as STRIPE_WEBHOOK_SECRET.`);
      }
    }
  }

  console.log("");
  console.log("  Product and price ids (" + (live ? "LIVE" : "test mode") + "), for Render → your service → Environment:");
  for (const [k, v] of Object.entries(found)) console.log(`     ${k}=${v}`);
  console.log("");
  console.log("  Next steps");
  console.log(color.dim("  1. Restart TOGETHER so it reads the new values."));
  if (!process.env.STRIPE_WEBHOOK_SECRET && !process.argv.includes("--webhook")) {
    console.log(color.dim("  2. Webhook (keeps renewals and cancellations in sync):"));
    console.log(color.dim("     local:  stripe listen --forward-to localhost:" + (process.env.PORT || 3000) + "/api/stripe/webhook"));
    console.log(color.dim("             then put the printed whsec_… value into STRIPE_WEBHOOK_SECRET"));
    console.log(color.dim("     online: npm run stripe:setup -- --webhook   (with APP_URL set to your https address)"));
  }
  console.log(color.dim("  Test card: 4242 4242 4242 4242, any future date, any CVC."));
  console.log("");
} catch (e) {
  log.fail("Stripe setup failed: " + (e?.message ?? e), e?.type === "StripeAuthenticationError" ? "Check STRIPE_SECRET_KEY." : undefined);
  process.exit(1);
}
