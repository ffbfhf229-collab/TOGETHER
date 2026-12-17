import fs from "node:fs";
import path from "node:path";

/**
 * Configuration for TOGETHER ADMIN. Admin secrets live in together-admin/.env.local
 * (Next.js loads it); shared settings (database, Stripe, app URL) are read from
 * the TOGETHER app's own env file (../.env.local, or TOGETHER_ENV_FILE). Values that
 * are already set in the environment always win, so nothing is overwritten.
 */
let sharedLoaded = false;
function loadShared() {
  if (sharedLoaded) return;
  sharedLoaded = true;
  const file = process.env.TOGETHER_ENV_FILE || path.resolve(process.cwd(), "..", ".env.local");
  let text: string;
  try {
    // Runtime configuration stays outside the deployment bundle. Tracing this
    // dynamic path would otherwise include the parent project and local files.
    text = fs.readFileSync(/* turbopackIgnore: true */ file, "utf8");
  } catch {
    return;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined || process.env[key] === "") process.env[key] = value;
  }
}

export class ConfigError extends Error {}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
function normalizeDatabaseUrl(raw: string) {
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  if (!LOCAL_HOSTS.has(u.hostname) && u.searchParams.get("sslmode") === "require" && process.env.DATABASE_SSL_VERIFY !== "false") {
    u.searchParams.set("sslmode", "verify-full");
  }
  return u.toString();
}

/** Real production build (next build / next start). Test hooks are never honoured here. */
export const realProduction = () => process.env.NODE_ENV === "production";

/**
 * Production rules (strong password + 2FA required, https only). Always on in a
 * production build; ADMIN_ENFORCE_PRODUCTION_RULES=true turns them on in
 * development too. Nothing can turn them off.
 */
export const productionRules = () => realProduction() || process.env.ADMIN_ENFORCE_PRODUCTION_RULES === "true";

function bytesKey(name: string, value: string | undefined): Buffer {
  if (!value) throw new ConfigError(`${name} is not set. Run "npm run admin:setup" (development) or set it on the host.`);
  const buf = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64url");
  if (buf.length !== 32) throw new ConfigError(`${name} must be 32 bytes (64 hex characters or 43 base64url characters).`);
  return buf;
}

function databaseUrl(): string {
  const e = process.env;
  if (e.ADMIN_DATABASE_URL) return normalizeDatabaseUrl(e.ADMIN_DATABASE_URL);
  if (e.DATABASE_MODE === "external") {
    if (!e.DATABASE_ADMIN_URL) throw new ConfigError("DATABASE_ADMIN_URL (or ADMIN_DATABASE_URL) is required with DATABASE_MODE=external.");
    return normalizeDatabaseUrl(e.DATABASE_ADMIN_URL);
  }
  const port = Number(e.DB_PORT || 54329);
  const pw = encodeURIComponent(e.DB_SUPERUSER_PASSWORD || "");
  return `postgres://postgres:${pw}@127.0.0.1:${port}/${e.DB_NAME || "together"}`;
}

const num = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : def;
};

export function config() {
  loadShared();
  const e = process.env;
  const prodBuild = realProduction();
  const adminUrl = (e.ADMIN_URL || "").replace(/\/$/, "");
  return {
    production: productionRules(),
    adminUrl,
    secureCookies: adminUrl.startsWith("https://"),
    sessionSecret: () => bytesKey("ADMIN_SESSION_SECRET", e.ADMIN_SESSION_SECRET),
    encryptionKey: () => bytesKey("ADMIN_ENCRYPTION_KEY", e.ADMIN_ENCRYPTION_KEY),
    // .env files must write each $ of the hash as \$ (Next.js expands $NAME); a stray backslash is removed here.
    bootstrapHash: (e.ADMIN_OWNER_PASSWORD_HASH || "").replaceAll("\\$", "$"),
    allowedIps: (e.ADMIN_ALLOWED_IPS || "").split(",").map((s) => s.trim()).filter(Boolean),
    idleMinutes: num(e.ADMIN_IDLE_MINUTES, 30, 1, 120),
    absoluteHours: num(e.ADMIN_SESSION_HOURS, 8, 1, 24),
    // Requests per minute for one signed-in session (all routes together).
    sessionRateLimit: num(e.ADMIN_RATE_LIMIT_PER_MINUTE, 300, 30, 10000),
    databaseUrl,
    mainAppUrl: (e.ADMIN_MAIN_APP_URL || e.APP_URL || "http://127.0.0.1:3000").replace(/\/$/, ""),
    stripe: {
      secretKey: e.STRIPE_SECRET_KEY || "",
      // Test hook (fake Stripe server); ignored in a production build.
      apiBase: !prodBuild ? e.ADMIN_STRIPE_API_BASE || "" : "",
    },
    render: {
      apiKey: e.RENDER_API_KEY || "",
      serviceId: e.RENDER_SERVICE_ID || "",
      apiBase: (!prodBuild && e.ADMIN_RENDER_API_BASE) || "https://api.render.com/v1",
    },
    github: {
      repo: e.GITHUB_REPOSITORY || "",
      token: e.GITHUB_TOKEN || "",
      apiBase: (!prodBuild && e.ADMIN_GITHUB_API_BASE) || "https://api.github.com",
    },
    clientIpHeader: (e.CLIENT_IP_HEADER || "").trim().toLowerCase(),
    trustedProxyHops: Math.max(1, Math.floor(Number(e.TRUSTED_PROXY_HOPS)) || 1),
    buildId: e.TOGETHER_BUILD || "",
  };
}

export type AdminConfig = ReturnType<typeof config>;
