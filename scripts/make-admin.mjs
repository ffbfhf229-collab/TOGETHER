#!/usr/bin/env node
// Grants a staff role to an existing account. Run it on the server, with access
// to the database: there is deliberately no way to do this from the app itself.
//
//   npm run make-admin -- someone@example.com            → admin
//   npm run make-admin -- someone@example.com moderator  → platform moderator
//   npm run make-admin -- someone@example.com user       → back to a normal member
//
// Hosted database (e.g. Neon behind Render, which has no shell on the free plan):
// run it on your own computer with DATABASE_MODE=external and DATABASE_ADMIN_URL
// set in the environment (see DEPLOY_RENDER.md → First admin). Values in the
// environment win over 04_APP/.env.local.
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl } from "./lib/env.mjs";

const [email, role = "admin"] = process.argv.slice(2);
if (!email || !["admin", "moderator", "user"].includes(role)) {
  console.error("Usage: npm run make-admin -- <email> [admin|moderator|user]");
  process.exit(1);
}
loadEnv(); // fills in what the environment doesn't set, from 04_APP/.env.local when it exists
const env = process.env;
if (env.DATABASE_MODE !== "external" && !env.DB_SUPERUSER_PASSWORD) {
  console.error("No database configured: run START_TOGETHER.bat once (local install), or set DATABASE_MODE=external and DATABASE_ADMIN_URL (hosted database).");
  process.exit(1);
}
const url = env.DATABASE_MODE === "external" ? adminDatabaseUrl(env) : adminDatabaseUrl(env, env.DB_NAME || "together");
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const rows = await sql.begin(async (tx) => {
    await tx`select set_config('app.ctx', 'cli', true)`;
    const updated = await tx`
      update public.users set role = ${role}
       where lower(email) = lower(${email}) and deleted_at is null
       returning id, email, role`;
    if (updated.length) {
      await tx`insert into public.audit_log (actor_id, action, target_type, target_id, details)
               values (null, 'cli.set_role', 'user', ${updated[0].id}, ${sql.json({ role })})`;
    }
    return updated;
  });
  if (!rows.length) {
    console.error(`No account with the e-mail ${email}. Sign up in the app first.`);
    process.exitCode = 1;
  } else {
    console.log(`✓ ${rows[0].email} is now: ${rows[0].role}`);
  }
} catch (e) {
  console.error("Failed: " + e.message + (env.DATABASE_MODE === "external" ? "\nCheck DATABASE_ADMIN_URL." : "\nIs the database running? Start TOGETHER first (START_TOGETHER.bat)."));
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 });
}
