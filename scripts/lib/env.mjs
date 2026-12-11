// Shared helpers for the launcher and database scripts (plain Node, no build step).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const ROOT_DIR = path.resolve(APP_DIR, "..");
export const ENV_FILE = path.join(APP_DIR, ".env.local");
export const ENV_EXAMPLE = path.join(APP_DIR, ".env.example");

/** Minimal .env parser: KEY=value, # comments, optional quotes. */
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function readEnvFile(file = ENV_FILE) {
  if (!fs.existsSync(file)) return null;
  return parseEnv(fs.readFileSync(file, "utf8"));
}

/** Sets KEY=value in an env file, keeping comments and order. */
export function setEnvValues(values, file = ENV_FILE) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  for (const [key, value] of Object.entries(values)) {
    const re = new RegExp(`^${key}=.*$`, "m");
    const line = `${key}=${value}`;
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\s*$/, "")}\n${line}\n`;
  }
  fs.writeFileSync(file, text);
}

export const secret = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export const hexSecret = (bytes = 32) => crypto.randomBytes(bytes).toString("hex");

/** Loads .env.local into process.env (without overwriting what is already set). */
export function loadEnv() {
  const env = readEnvFile();
  if (!env) return null;
  for (const [k, v] of Object.entries(env)) {
    if (process.env[k] === undefined || process.env[k] === "") process.env[k] = v;
  }
  return env;
}

export function dataDir(env = process.env) {
  const configured = env.DATA_DIR || "../data";
  return path.resolve(APP_DIR, configured);
}

/** The least-privilege role the app itself connects as (Row Level Security applies to it). */
export const APP_ROLE = "together_app";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Makes a hosted PostgreSQL connection string (Neon, Supabase, Render…) safe for
 * postgres.js:
 *   • drops channel_binding: a libpq-only option that postgres.js would send to
 *     the server as a setting, which the server rejects;
 *   • turns sslmode=require into verify-full for remote hosts: postgres.js's
 *     "require" encrypts but accepts any certificate, verify-full also checks it.
 *     DATABASE_SSL_VERIFY=false keeps "require" (servers with self-signed certificates).
 * src/server/env.ts has the same rules for the app; keep the two in step.
 */
export function normalizeDatabaseUrl(raw, env = process.env) {
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  if (!LOCAL_HOSTS.has(u.hostname) && u.searchParams.get("sslmode") === "require" && env.DATABASE_SSL_VERIFY !== "false") {
    u.searchParams.set("sslmode", "verify-full");
  }
  return u.toString();
}

/**
 * The owner connection used for migrations and admin scripts. With an external
 * server it is DATABASE_ADMIN_URL as given: that URL already names the app's
 * database (e.g. "neondb"), so the database argument is ignored there.
 */
export function adminDatabaseUrl(env = process.env, database) {
  if (env.DATABASE_MODE === "external") {
    if (!env.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL is required when DATABASE_MODE=external");
    return normalizeDatabaseUrl(env.DATABASE_ADMIN_URL, env);
  }
  const port = Number(env.DB_PORT || 54329);
  const pw = encodeURIComponent(env.DB_SUPERUSER_PASSWORD || "");
  return `postgres://postgres:${pw}@127.0.0.1:${port}/${database ?? "postgres"}`;
}

/**
 * The connection the app uses (role together_app). DATABASE_URL when set;
 * otherwise, for an external server, the same host and database as
 * DATABASE_ADMIN_URL with together_app and DB_APP_PASSWORD, so a hosted
 * deployment needs only one connection string.
 */
export function appDatabaseUrl(env = process.env) {
  if (env.DATABASE_URL) return normalizeDatabaseUrl(env.DATABASE_URL, env);
  if (env.DATABASE_MODE === "external" && env.DATABASE_ADMIN_URL && env.DB_APP_PASSWORD) {
    const u = new URL(env.DATABASE_ADMIN_URL);
    u.username = APP_ROLE;
    u.password = encodeURIComponent(env.DB_APP_PASSWORD);
    return normalizeDatabaseUrl(u.toString(), env);
  }
  throw new Error("DATABASE_URL is not set (with DATABASE_MODE=external it is derived from DATABASE_ADMIN_URL and DB_APP_PASSWORD).");
}

export const color = {
  bold: (s) => `\x1b[1m${s}\x1b[22m`,
  dim: (s) => `\x1b[2m${s}\x1b[22m`,
  green: (s) => `\x1b[32m${s}\x1b[39m`,
  red: (s) => `\x1b[31m${s}\x1b[39m`,
  yellow: (s) => `\x1b[33m${s}\x1b[39m`,
  blue: (s) => `\x1b[34m${s}\x1b[39m`,
  cyan: (s) => `\x1b[36m${s}\x1b[39m`,
};

export const log = {
  step: (n, total, msg) => console.log(`${color.blue(`[${n}/${total}]`)} ${msg}`),
  ok: (msg) => console.log(`      ${color.green("✓")} ${msg}`),
  warn: (msg) => console.log(`      ${color.yellow("!")} ${msg}`),
  info: (msg) => console.log(`      ${color.dim(msg)}`),
  fail: (msg, hint) => {
    console.log(`\n${color.red("✗ " + msg)}`);
    if (hint) console.log(`  ${hint.split("\n").join("\n  ")}`);
  },
};
