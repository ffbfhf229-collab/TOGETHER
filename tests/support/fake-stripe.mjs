// A tiny stand-in for the parts of the Stripe API the app calls in tests:
// prices, subscriptions, invoice payments, charges, customers and Checkout.
// Loopback only; nothing leaves this computer. The app talks to it when
// STRIPE_API_BASE is set and NODE_ENV is not "production".
import http from "node:http";

/** Stripe's form encoding ("items[0][price]=x") → a flat map of those keys. */
function parseForm(text) {
  const out = {};
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}

export async function startFakeStripe() {
  const subscriptions = new Map();
  /** payment intent id → invoice ids it paid */
  const invoicePayments = new Map();
  /** price id → Price object (seed with prices.set before the app reads them) */
  const prices = new Map();
  /** charge id → Charge object */
  const charges = new Map();
  /** every Checkout Session the app created, with its form fields */
  const checkoutSessions = [];
  /** every subscription update, with its form fields */
  const subscriptionUpdates = [];
  /** product id → Product object */
  const products = new Map();
  /** every Product or Price created through the API */
  const created = [];
  const calls = [];
  let seq = 0;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    calls.push(`${req.method} ${url.pathname}`);
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json", "Request-Id": "req_fake" });
      res.end(JSON.stringify(body));
    };
    const missing = () => send(404, { error: { type: "invalid_request_error", code: "resource_missing", message: `No such object: ${url.pathname}` } });
    const list = (data) => send(200, { object: "list", has_more: false, url: url.pathname, data });
    const withBody = (fn) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => fn(parseForm(raw)));
    };

    const sub = url.pathname.match(/^\/v1\/subscriptions\/([\w-]+)$/);
    if (req.method === "GET" && sub) {
      const found = subscriptions.get(sub[1]);
      return found ? send(200, found) : missing();
    }
    if (req.method === "POST" && sub) {
      return withBody((form) => {
        const found = subscriptions.get(sub[1]);
        if (!found) return missing();
        subscriptionUpdates.push({ id: sub[1], form });
        const next = structuredClone(found);
        const priceId = form["items[0][price]"];
        if (priceId) {
          const itemId = form["items[0][id]"];
          const item = next.items.data.find((i) => i.id === itemId) ?? next.items.data[0];
          item.price = prices.get(priceId) ?? { id: priceId, object: "price" };
        }
        if ("cancel_at_period_end" in form) next.cancel_at_period_end = form.cancel_at_period_end === "true";
        for (const [k, v] of Object.entries(form)) {
          const m = k.match(/^metadata\[(.+)\]$/);
          if (m) next.metadata = { ...next.metadata, [m[1]]: v };
        }
        subscriptions.set(sub[1], next);
        send(200, next);
      });
    }
    if (req.method === "GET" && url.pathname === "/v1/subscriptions") {
      const customer = url.searchParams.get("customer");
      return list([...subscriptions.values()].filter((s) => s.customer === customer));
    }
    if (req.method === "GET" && url.pathname === "/v1/invoice_payments") {
      const pi = url.searchParams.get("payment[payment_intent]");
      return list((invoicePayments.get(pi) ?? []).map((invoice, i) => ({ id: `inpay_${i}`, object: "invoice_payment", invoice, status: "paid", payment: { type: "payment_intent", payment_intent: pi } })));
    }
    const product = url.pathname.match(/^\/v1\/products\/([\w-]+)$/);
    if (req.method === "GET" && product) {
      const found = products.get(product[1]);
      return found ? send(200, found) : missing();
    }
    if (req.method === "POST" && url.pathname === "/v1/products") {
      return withBody((form) => {
        created.push({ type: "product", form });
        send(200, { id: `prod_fake_${++seq}`, object: "product", name: form.name, active: true });
      });
    }
    if (req.method === "GET" && url.pathname === "/v1/prices") {
      const q = url.searchParams;
      return list([...prices.values()].filter((p) =>
        (!q.get("product") || p.product === q.get("product")) && (!q.get("active") || String(p.active) === q.get("active")) && (!q.get("type") || p.type === q.get("type"))));
    }
    if (req.method === "POST" && url.pathname === "/v1/prices") {
      return withBody((form) => {
        created.push({ type: "price", form });
        const p = { id: `price_fake_${++seq}`, object: "price", active: true, type: "recurring", currency: form.currency, unit_amount: Number(form.unit_amount), product: form.product, recurring: { interval: form["recurring[interval]"], interval_count: 1 } };
        prices.set(p.id, p);
        send(200, p);
      });
    }
    const price = url.pathname.match(/^\/v1\/prices\/([\w-]+)$/);
    if (req.method === "GET" && price) {
      const found = prices.get(price[1]);
      return found ? send(200, found) : missing();
    }
    const charge = url.pathname.match(/^\/v1\/charges\/([\w-]+)$/);
    if (req.method === "GET" && charge) {
      const found = charges.get(charge[1]);
      return found ? send(200, found) : missing();
    }
    if (req.method === "POST" && url.pathname === "/v1/customers") {
      return withBody((form) => send(200, { id: `cus_fake_${++seq}`, object: "customer", email: form.email ?? null, metadata: {} }));
    }
    if (req.method === "POST" && url.pathname === "/v1/checkout/sessions") {
      return withBody((form) => {
        const id = `cs_test_fake_${++seq}`;
        checkoutSessions.push({ id, form });
        send(200, { id, object: "checkout.session", mode: form.mode, customer: form.customer ?? null, url: `https://checkout.stripe.test/c/pay/${id}`, metadata: {} });
      });
    }
    return missing();
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    subscriptions,
    invoicePayments,
    prices,
    products,
    created,
    charges,
    checkoutSessions,
    subscriptionUpdates,
    calls,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}
