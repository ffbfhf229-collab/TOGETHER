import "server-only";
import path from "node:path";

/** Server configuration, read once from the environment (.env.local). */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. Start TOGETHER with START_TOGETHER.bat, which creates 04_APP/.env.local.`);
  return v;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Same rules as normalizeDatabaseUrl in scripts/lib/env.mjs (keep in step):
 * drop libpq's channel_binding (postgres.js would send it to the server, which
 * rejects it) and verify the certificate of remote servers (sslmode=require →
 * verify-full) unless DATABASE_SSL_VERIFY=false.
 */
function normalizeDatabaseUrl(raw: string): string {
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  if (!LOCAL_HOSTS.has(u.hostname) && u.searchParams.get("sslmode") === "require" && process.env.DATABASE_SSL_VERIFY !== "false") {
    u.searchParams.set("sslmode", "verify-full");
  }
  return u.toString();
}

const v = (name: string) => (process.env[name] || "").trim();

/** A whole, positive number of cents from an env var; null when unset or invalid. */
function cents(raw: string | undefined): number | null {
  const n = Number((raw ?? "").trim());
  return raw && Number.isInteger(n) && n > 0 ? n : null;
}

export const env = {
  get appUrl() {
    // On Render, RENDER_EXTERNAL_URL is the service's https://….onrender.com address.
    return (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").replace(/\/$/, "");
  },
  /** Google Search Console's HTML-tag token (the content="…" value only); ignored unless it looks like one. */
  get googleSiteVerification() {
    const raw = (process.env.GOOGLE_SITE_VERIFICATION ?? "").trim();
    return /^[A-Za-z0-9_-]{10,100}$/.test(raw) ? raw : null;
  },
  get secureCookies() {
    return this.appUrl.startsWith("https://");
  },
  get sessionSecret() {
    return required("SESSION_SECRET");
  },
  /** 32 bytes, written as 64 hex characters (local installs) or base64 (e.g. Render's generated values). */
  get documentKey() {
    const raw = required("DOCUMENT_ENCRYPTION_KEY").trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
    if (/^[A-Za-z0-9+/_-]{43}=?$/.test(raw)) {
      const key = Buffer.from(raw, "base64");
      if (key.length === 32) return key;
    }
    throw new Error("DOCUMENT_ENCRYPTION_KEY must be 64 hex characters or 32 bytes in base64");
  },
  /**
   * The app's connection (role together_app). With DATABASE_MODE=external and no
   * DATABASE_URL, it is derived from DATABASE_ADMIN_URL + DB_APP_PASSWORD.
   */
  get databaseUrl() {
    if (process.env.DATABASE_URL) return normalizeDatabaseUrl(process.env.DATABASE_URL);
    if (process.env.DATABASE_MODE === "external" && process.env.DATABASE_ADMIN_URL && process.env.DB_APP_PASSWORD) {
      const u = new URL(process.env.DATABASE_ADMIN_URL);
      u.username = "together_app";
      u.password = encodeURIComponent(process.env.DB_APP_PASSWORD);
      return normalizeDatabaseUrl(u.toString());
    }
    return required("DATABASE_URL");
  },
  /** Connections in the app's pool (default 12). Small hosted databases may want fewer. */
  get dbPoolMax() {
    const n = Math.floor(Number(process.env.DB_POOL_MAX));
    return n >= 2 && n <= 50 ? n : 12;
  },
  get dataDir() {
    // Runtime data (database, uploads) is outside the app: keep it out of the build trace.
    return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.DATA_DIR || "../data");
  },
  get storageDir() {
    return path.join(this.dataDir, "storage");
  },
  get outboxDir() {
    return path.join(this.dataDir, "outbox");
  },
  /**
   * Outgoing mail. Precedence: a generic SMTP server (SMTP_HOST) → Gmail
   * (GMAIL_USER + GMAIL_APP_PASSWORD: smtp.gmail.com, port 465, TLS) → the local
   * outbox folder. MAIL_TRANSPORT=outbox forces the outbox (tests).
   */
  smtp: {
    get mode(): "smtp" | "gmail" | "outbox" {
      if (process.env.MAIL_TRANSPORT === "outbox") return "outbox";
      if (process.env.SMTP_HOST) return "smtp";
      if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) return "gmail";
      return "outbox";
    },
    get host() { return this.mode === "smtp" ? process.env.SMTP_HOST! : this.mode === "gmail" ? "smtp.gmail.com" : ""; },
    get port() { return this.mode === "gmail" ? 465 : Number(process.env.SMTP_PORT || 587); },
    get secure() { return this.port === 465; },
    /**
     * On other ports, refuse to send unless the server upgrades to TLS (STARTTLS),
     * so passwords and codes never travel in clear text. Local test servers
     * (localhost) and SMTP_REQUIRE_TLS=false are exempt.
     */
    get requireTLS() { return !this.secure && process.env.SMTP_REQUIRE_TLS !== "false" && !LOCAL_HOSTS.has(this.host); },
    get user() { return this.mode === "gmail" ? process.env.GMAIL_USER!.trim() : process.env.SMTP_USER || ""; },
    // Google shows app passwords in groups of four ("abcd efgh ijkl mnop"): the spaces are not part of it.
    get pass() { return this.mode === "gmail" ? process.env.GMAIL_APP_PASSWORD!.replace(/\s+/g, "") : process.env.SMTP_PASS || ""; },
    // Gmail only sends as the signed-in address (or an alias set up under "Send mail as").
    get from() { return this.mode === "gmail" ? process.env.MAIL_FROM_GMAIL || `TOGETHER <${process.env.GMAIL_USER!.trim()}>` : process.env.MAIL_FROM || "TOGETHER <no-reply@localhost>"; },
    get replyTo() { return process.env.OPERATOR_EMAIL || (this.mode === "gmail" ? process.env.GMAIL_USER!.trim() : ""); },
  },
  stripe: {
    get secretKey() { return process.env.STRIPE_SECRET_KEY || ""; },
    get webhookSecret() { return process.env.STRIPE_WEBHOOK_SECRET || ""; },
    // ── Paid plans (src/lib/plans.ts). Checkout for a plan needs its Product and a Price. ──
    get productPremium() { return v("STRIPE_PRODUCT_PREMIUM"); },
    get pricePremiumMonthly() { return v("STRIPE_PRICE_PREMIUM_MONTHLY"); },
    get pricePremiumYearly() { return v("STRIPE_PRICE_PREMIUM_YEARLY"); },
    get productClub() { return v("STRIPE_PRODUCT_CLUB"); },
    // STRIPE_PRICE_CLUB / _ANNUAL are the names used before Dec 2026; still accepted.
    get priceClubMonthly() { return v("STRIPE_PRICE_CLUB_MONTHLY") || v("STRIPE_PRICE_CLUB"); },
    get priceClubYearly() { return v("STRIPE_PRICE_CLUB_YEARLY") || v("STRIPE_PRICE_CLUB_ANNUAL"); },
    /** Display amounts (cents) that override src/lib/plans.ts while Stripe can't be asked; Stripe's own amount wins. */
    displayCents(plan: "premium" | "club", interval: "month" | "year") {
      return cents(process.env[`${plan.toUpperCase()}_PRICE_${interval === "month" ? "MONTHLY" : "YEARLY"}_CENTS`]);
    },
    // ── Legacy member tiers: no longer sold. Kept so existing subscriptions still map to their plan. ──
    get pricePlus() { return v("STRIPE_PRICE_PLUS"); },
    get priceMaster() { return v("STRIPE_PRICE_MASTER"); },
    get pricePlusAnnual() { return v("STRIPE_PRICE_PLUS_ANNUAL"); },
    get priceMasterAnnual() { return v("STRIPE_PRICE_MASTER_ANNUAL"); },
    /** Club Prices under their pre-Dec-2026 names, so subscriptions on them still map to CLUB. */
    get legacyClubPrices() { return [v("STRIPE_PRICE_CLUB"), v("STRIPE_PRICE_CLUB_ANNUAL")]; },
    /** The Stripe API can be called (secret key present). FREE never needs it. */
    get configured() {
      return Boolean(this.secretKey);
    },
    /** Signed webhooks can be accepted. */
    get webhooksConfigured() {
      return Boolean(this.secretKey && this.webhookSecret);
    },
    /**
     * Checkout for a plan can start: API key, webhook secret (the payment is
     * confirmed by Stripe, not by the browser), the plan's Product and at least
     * one of its Prices. billing.ts additionally checks each Price in Stripe.
     */
    planConfigured(plan: "premium" | "club") {
      const product = plan === "premium" ? this.productPremium : this.productClub;
      const prices = plan === "premium" ? [this.pricePremiumMonthly, this.pricePremiumYearly] : [this.priceClubMonthly, this.priceClubYearly];
      return this.webhooksConfigured && Boolean(product) && prices.some(Boolean);
    },
    /**
     * Automated tests only: a stand-in Stripe API on this computer. Ignored in
     * production builds, for other hosts, and whenever a live key is in use.
     */
    get testApi(): URL | null {
      const raw = process.env.STRIPE_API_BASE;
      if (!raw || process.env.NODE_ENV === "production" || !this.secretKey.startsWith("sk_test_")) return null;
      try {
        const url = new URL(raw);
        return url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost") ? url : null;
      } catch {
        return null;
      }
    },
  },
  /** WebRTC (calls and voice rooms). TURN credentials are minted per member, never shipped to the browser as-is. */
  rtc: {
    get stunUrls() { return (process.env.NEXT_PUBLIC_STUN_URLS || "").split(",").map((x) => x.trim()).filter(Boolean); },
    get turnUrls() { return (process.env.TURN_URLS || "").split(",").map((x) => x.trim()).filter(Boolean); },
    get turnSecret() { return process.env.TURN_SECRET || ""; },
  },
  operator: {
    get name() { return process.env.OPERATOR_NAME || ""; },
    get address() { return process.env.OPERATOR_ADDRESS || ""; },
    get email() { return process.env.OPERATOR_EMAIL || ""; },
    get phone() { return process.env.OPERATOR_PHONE || ""; },
    get representative() { return process.env.OPERATOR_REPRESENTATIVE || ""; },
    get vatId() { return process.env.OPERATOR_VAT_ID || ""; },
  },
};
