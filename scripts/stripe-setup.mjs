#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// Creates (or finds) the TOGETHER products and monthly prices in your Stripe
// account and writes their ids to 04_APP/.env.local:
//
//   PLUS   €2.99 / month  → STRIPE_PRICE_PLUS
//   MASTER €7.99 / month  → STRIPE_PRICE_MASTER
//   CLUB   €9.99 / month  → STRIPE_PRICE_CLUB
//
// Usage:  npm run stripe:setup                 (uses STRIPE_SECRET_KEY from .env.local)
//         npm run stripe:setup -- --webhook    (also registers the webhook endpoint at
//                                               APP_URL/api/stripe/webhook; needs a public https APP_URL)
//
//         npm run stripe:setup -- --live     (required to run with a live key, sk_live_…)
//
// Safe to run again: prices are found through their lookup keys and reused.
// Test keys (sk_test_…) only, unless --live is given. Nothing here charges anyone.
// At the end the price ids are listed for a hosted deployment (Render →
// Environment); they are identifiers, not secrets.
// ─────────────────────────────────────────────────────────────────────────────
import Stripe from "stripe";
import { ENV_FILE, loadEnv, setEnvValues, log, color } from "./lib/env.mjs";

const PLANS = [
  { key: "plus", env: "STRIPE_PRICE_PLUS", name: "TOGETHER Plus", cents: 299, description: "More posts, profile extras and a Plus badge." },
  { key: "master", env: "STRIPE_PRICE_MASTER", name: "TOGETHER Master", cents: 799, description: "Unlimited posts, all extras and promotion credits." },
  { key: "club", env: "STRIPE_PRICE_CLUB", name: "TOGETHER Club", cents: 999, description: "Public listing, events and announcements for a verified club." },
];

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
  "charge.refunded",
];

const env = loadEnv();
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
if (live && !process.argv.includes("--live")) {
  log.fail("STRIPE_SECRET_KEY is a LIVE key.", "This creates real products in your live Stripe account. Use a test key (sk_test_…) for the test deployment,\nor run again with --live once you deliberately set up live payments.");
  process.exit(1);
}
const stripe = new Stripe(key, { appInfo: { name: "TOGETHER setup", version: "1.0.0" }, maxNetworkRetries: 2 });

console.log("");
console.log(color.bold("  ◯•  TOGETHER · Stripe setup") + "  " + (live ? color.yellow("LIVE mode") : color.dim("test mode")));
console.log("");

try {
  const found = {};
  for (const plan of PLANS) {
    const lookupKey = `together_${plan.key}_monthly_eur`;
    const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
    let price = existing.data[0];
    if (price && (price.unit_amount !== plan.cents || price.currency !== "eur" || price.recurring?.interval !== "month")) {
      log.warn(`${plan.name}: the existing price ${price.id} doesn't match €${(plan.cents / 100).toFixed(2)}/month; creating a new one.`);
      price = undefined;
    }
    if (!price) {
      const product = await stripe.products.create({ name: plan.name, description: plan.description, metadata: { together_plan: plan.key } });
      price = await stripe.prices.create({
        product: product.id,
        currency: "eur",
        unit_amount: plan.cents,
        recurring: { interval: "month" },
        lookup_key: lookupKey,
        transfer_lookup_key: true,
        tax_behavior: "inclusive",
        metadata: { together_plan: plan.key },
      });
      log.ok(`${plan.name}: created ${price.id}`);
    } else {
      log.ok(`${plan.name}: using ${price.id}`);
    }
    found[plan.env] = price.id;
  }
  setEnvValues(found, ENV_FILE);
  log.ok(`Price ids saved to ${color.dim("04_APP/.env.local")}`);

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
  console.log("  Price ids (" + (live ? "LIVE" : "test mode") + "), for Render → your service → Environment:");
  for (const plan of PLANS) console.log(`     ${plan.env}=${found[plan.env]}`);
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
