#!/usr/bin/env node
// Owner account tools for TOGETHER ADMIN. Run on the server (or your machine) with
// database access; there is no web route for any of this. Prints no secrets except
// the 2FA setup key, which is shown once in your own terminal so you can add it to an
// authenticator app.
//
//   npm run admin:owner -- status
//   npm run admin:owner -- set-password      (asks for the new password; or pipe it in)
//   npm run admin:owner -- enable-2fa        (shows a key, asks for a code to confirm)
//   npm run admin:owner -- disable-2fa       (lost device; then enable it again)
//   npm run admin:owner -- unlock            (clears sign-in lockouts)
//   npm run admin:owner -- revoke-sessions   (signs out every browser)
import postgres from "postgres";
import { bytesKey, databaseUrl, loadEnv, readSecret } from "./lib/env.mjs";
import { decryptSecret, encryptSecret, hashPassword, isPasswordHash, newTotpSecret, otpauthUri, passwordProblems, verifyTotp } from "../src/server/crypto.ts";

const env = loadEnv();
const cmd = process.argv[2];
const COMMANDS = ["status", "set-password", "enable-2fa", "disable-2fa", "unlock", "revoke-sessions"];
if (!COMMANDS.includes(cmd)) {
  console.log(`Usage: npm run admin:owner -- <${COMMANDS.join("|")}>`);
  process.exit(cmd ? 1 : 0);
}

const sql = postgres(databaseUrl(env), { max: 1, onnotice: () => {}, connection: { application_name: "together-admin-cli" } });
const who = `cli:${process.env.USERNAME || process.env.USER || "unknown"}`.slice(0, 60);

async function log(t, kind, action, metadata = {}) {
  await t`insert into owner_admin.auth_events (kind, ip, user_agent, detail) values (${kind}, 'cli', ${who}, ${t.json({ via: "cli", ...metadata })})`;
  const [o] = await t`select admin_id from owner_admin.owner where id = 1`;
  await t`insert into owner_admin.audit_log (admin_id, action, target_type, target_id, metadata, ip)
          values (${o?.admin_id ?? null}, ${action}, 'owner', ${o?.admin_id ?? null}, ${t.json({ via: "cli", ...metadata })}, 'cli')`;
}

async function owner() {
  const [o] = await sql`select admin_id, display_name, password_hash, password_changed_at, totp_secret, totp_enabled_at, totp_last_step from owner_admin.owner where id = 1`;
  return o ?? null;
}

try {
  const [{ ok }] = await sql`select to_regclass('owner_admin.owner') is not null as ok`;
  if (!ok) throw new Error("The admin tables are missing. Run the database migrations first (npm run db:migrate).");

  if (cmd === "status") {
    const o = await owner();
    const [s] = await sql`select count(*)::int as n from owner_admin.sessions where revoked_at is null and expires_at > now()`;
    const [l] = await sql`select count(*)::int as n from owner_admin.login_throttle where locked_until > now()`;
    console.log(
      o
        ? [
            `Owner:              ${o.display_name}`,
            `Password:           ${o.password_changed_at ? `set ${o.password_changed_at.toISOString().slice(0, 10)}` : "temporary (from ADMIN_OWNER_PASSWORD_HASH)"}`,
            `Two-factor:         ${o.totp_enabled_at ? `on since ${o.totp_enabled_at.toISOString().slice(0, 10)}` : "off"}`,
            `Open sessions:      ${s.n}`,
            `Active lockouts:    ${l.n}`,
            `Production ready:   ${o.password_changed_at && o.totp_enabled_at ? "yes" : "no (set a strong password and turn on 2FA)"}`,
          ].join("\n")
        : "No owner yet. It is created at the first sign-in from ADMIN_OWNER_PASSWORD_HASH, or now with set-password.",
    );
  }

  if (cmd === "set-password") {
    const pw = process.env.ADMIN_NEW_PASSWORD ?? (await readSecret("New owner password: "));
    const problems = passwordProblems(pw ?? "");
    if (problems.length) throw new Error(`Password refused:\n - ${problems.join("\n - ")}`);
    if (process.stdin.isTTY && !process.env.ADMIN_NEW_PASSWORD) {
      const again = await readSecret("Repeat it: ");
      if (again !== pw) throw new Error("The two entries do not match.");
    }
    const hash = await hashPassword(pw);
    if (!isPasswordHash(hash)) throw new Error("Hashing failed.");
    await sql.begin(async (t) => {
      await t`insert into owner_admin.owner (id, password_hash, password_changed_at) values (1, ${hash}, now())
              on conflict (id) do update set password_hash = excluded.password_hash, password_changed_at = now(), updated_at = now()`;
      const ended = await t`update owner_admin.sessions set revoked_at = now(), revoked_reason = 'password_changed' where revoked_at is null returning id`;
      await t`delete from owner_admin.login_throttle`;
      await log(t, "password_changed", "cli.set_password", { sessionsEnded: ended.length });
    });
    console.log("Password changed. Every session was signed out.");
  }

  if (cmd === "enable-2fa") {
    const key = bytesKey("ADMIN_ENCRYPTION_KEY", env.ADMIN_ENCRYPTION_KEY);
    const o = await owner();
    if (!o) throw new Error("Set the owner password first (set-password).");
    if (o.totp_enabled_at) throw new Error("Two-factor is already on. Use disable-2fa first if you are replacing the device.");
    const secret = newTotpSecret();
    console.log("\nAdd this key to your authenticator app (Google Authenticator, 1Password, Authy, ...):");
    console.log(`  Key:  ${secret.replace(/(.{4})/g, "$1 ").trim()}`);
    console.log(`  Link: ${otpauthUri(secret)}\n`);
    const code = (process.env.ADMIN_TOTP_CODE ?? (await readSecret("Code shown by the app: "))).replace(/\s/g, "");
    const step = verifyTotp(secret, code, null);
    if (step === null) throw new Error("That code does not match. Check the phone's clock and run enable-2fa again.");
    await sql.begin(async (t) => {
      await t`update owner_admin.owner set totp_secret = ${encryptSecret(secret, key)}, totp_pending = null, totp_enabled_at = now(), totp_last_step = ${step}, updated_at = now() where id = 1`;
      const ended = await t`update owner_admin.sessions set revoked_at = now(), revoked_reason = '2fa_changed' where revoked_at is null returning id`;
      await log(t, "totp_enabled", "cli.enable_2fa", { sessionsEnded: ended.length });
    });
    // Check the stored copy decrypts with the server's key.
    const after = await owner();
    if (decryptSecret(after.totp_secret, key) !== secret) throw new Error("Stored key could not be read back. Check ADMIN_ENCRYPTION_KEY.");
    console.log("Two-factor authentication is on. Every session was signed out.");
  }

  if (cmd === "disable-2fa") {
    await sql.begin(async (t) => {
      await t`update owner_admin.owner set totp_secret = null, totp_pending = null, totp_enabled_at = null, updated_at = now() where id = 1`;
      const ended = await t`update owner_admin.sessions set revoked_at = now(), revoked_reason = '2fa_changed' where revoked_at is null returning id`;
      await log(t, "totp_disabled", "cli.disable_2fa", { sessionsEnded: ended.length });
    });
    console.log("Two-factor authentication is off and every session was signed out. In production nobody can sign in until you run enable-2fa again.");
  }

  if (cmd === "unlock") {
    const r = await sql.begin(async (t) => {
      const rows = await t`delete from owner_admin.login_throttle returning key`;
      await log(t, "lockout", "cli.unlock", { cleared: rows.length });
      return rows.length;
    });
    console.log(`Cleared ${r} sign-in counter(s).`);
  }

  if (cmd === "revoke-sessions") {
    const n = await sql.begin(async (t) => {
      const rows = await t`update owner_admin.sessions set revoked_at = now(), revoked_reason = 'revoked_from_cli' where revoked_at is null returning id`;
      await log(t, "session_revoked", "cli.revoke_sessions", { sessionsEnded: rows.length });
      return rows.length;
    });
    console.log(`Signed out ${n} session(s).`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 });
}
