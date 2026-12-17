#!/usr/bin/env node
// Development setup for TOGETHER ADMIN. Adds what is missing to together-admin/.env.local
// and never changes a key that is already there. Prints key names only, never values.
//
//   ADMIN_TEMP_PASSWORD=<temporary password> npm run admin:setup
//
// The temporary password is stored only as a scrypt hash (ADMIN_OWNER_PASSWORD_HASH).
// It is used once, to create the owner the first time someone signs in; after that
// the owner row in the database is the source of truth (change it in Settings or with
// npm run admin:owner -- set-password).
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { ADMIN_DIR, ADMIN_ENV, appendMissing, readEnvFile } from "./lib/env.mjs";
import { hashPassword } from "../src/server/crypto.ts";

if (process.env.NODE_ENV === "production") {
  console.error("admin:setup is for development. In production set ADMIN_SESSION_SECRET, ADMIN_ENCRYPTION_KEY, ADMIN_URL and the owner password with npm run admin:owner.");
  process.exit(1);
}

const existing = readEnvFile(ADMIN_ENV);
const entries = {
  ADMIN_URL: "http://127.0.0.1:3100",
  ADMIN_SESSION_SECRET: crypto.randomBytes(32).toString("base64url"),
  ADMIN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64url"),
};

const temp = process.env.ADMIN_TEMP_PASSWORD;
if (!("ADMIN_OWNER_PASSWORD_HASH" in existing)) {
  if (!temp) {
    console.error("Set ADMIN_TEMP_PASSWORD for this command so the owner's temporary password can be hashed, for example:\n  ADMIN_TEMP_PASSWORD=<password> npm run admin:setup");
    process.exit(1);
  }
  entries.ADMIN_OWNER_PASSWORD_HASH = await hashPassword(temp);
}

try {
  const origin = execFileSync("git", ["-C", ADMIN_DIR, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const m = origin.match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/);
  if (m) entries.GITHUB_REPOSITORY = m[1];
} catch {
  // no git remote: deploy status just shows "not configured"
}

const added = appendMissing(ADMIN_ENV, entries, `Added by npm run admin:setup on ${new Date().toISOString().slice(0, 10)}`);
console.log(added.length ? `together-admin/.env.local: added ${added.join(", ")}` : "together-admin/.env.local already has every key; nothing changed.");
if ("ADMIN_OWNER_PASSWORD_HASH" in existing && temp) console.log("ADMIN_OWNER_PASSWORD_HASH was already set and was left as it is.");
console.log("Next: back up and migrate the database (npm run db:backup, npm run db:migrate), then npm run admin:dev and open http://127.0.0.1:3100");
