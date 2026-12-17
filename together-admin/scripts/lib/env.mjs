// Env helpers for the admin's command-line scripts. Never prints values.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ADMIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const ADMIN_ENV = path.join(ADMIN_DIR, ".env.local");
export const APP_ENV = process.env.TOGETHER_ENV_FILE || path.resolve(ADMIN_DIR, "..", ".env.local");

/** Parses KEY=value lines; "\$" becomes "$" (that is how .env files must write it for Next.js). */
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value.replaceAll("\\$", "$");
  }
  return out;
}

export function readEnvFile(file) {
  try {
    return parseEnv(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

/** process.env wins, then together-admin/.env.local, then the app's .env.local. */
export function loadEnv() {
  const merged = { ...readEnvFile(APP_ENV), ...readEnvFile(ADMIN_ENV) };
  for (const [k, v] of Object.entries(merged)) if (process.env[k] === undefined || process.env[k] === "") process.env[k] = v;
  return process.env;
}

/** Appends keys that are not in the file yet. Existing keys are never changed. Returns the keys written. */
export function appendMissing(file, entries, header) {
  const existing = readEnvFile(file);
  const add = Object.entries(entries).filter(([k, v]) => v !== undefined && v !== null && !(k in existing));
  if (!add.length) return [];
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = [];
  if (text && !text.endsWith("\n")) lines.push("");
  if (header) lines.push(`# ${header}`);
  for (const [k, v] of add) lines.push(`${k}=${String(v).replaceAll("$", "\\$")}`);
  fs.writeFileSync(file, text + lines.join(eol) + eol, { mode: 0o600 });
  return add.map(([k]) => k);
}

export function databaseUrl(e = process.env) {
  const norm = (raw) => {
    const u = new URL(raw);
    u.searchParams.delete("channel_binding");
    if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname) && u.searchParams.get("sslmode") === "require" && e.DATABASE_SSL_VERIFY !== "false") u.searchParams.set("sslmode", "verify-full");
    return u.toString();
  };
  if (e.ADMIN_DATABASE_URL) return norm(e.ADMIN_DATABASE_URL);
  if (e.DATABASE_MODE === "external") {
    if (!e.DATABASE_ADMIN_URL) throw new Error("DATABASE_ADMIN_URL (or ADMIN_DATABASE_URL) is required with DATABASE_MODE=external.");
    return norm(e.DATABASE_ADMIN_URL);
  }
  return `postgres://postgres:${encodeURIComponent(e.DB_SUPERUSER_PASSWORD || "")}@127.0.0.1:${Number(e.DB_PORT || 54329)}/${e.DB_NAME || "together"}`;
}

export function bytesKey(name, value) {
  if (!value) throw new Error(`${name} is not set. Run npm run admin:setup first.`);
  const buf = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64url");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes.`);
  return buf;
}

/** Reads a secret without echoing it (TTY), or the first line of piped stdin. */
export async function readSecret(prompt) {
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0];
  }
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let value = "";
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    const onData = (ch) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f" || c === "\b") value = value.slice(0, -1);
        else value += c;
      }
    };
    process.stdin.on("data", onData);
  });
}
