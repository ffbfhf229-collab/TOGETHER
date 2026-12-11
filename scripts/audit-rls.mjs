#!/usr/bin/env node
/**
 * Security self-check for the database: every table in the public and app
 * schemas must have row-level security switched on, the app role
 * must not own any table, and every RLS table needs at least one policy.
 * Read-only. Exit code 1 if anything is wrong.
 *
 *   node scripts/audit-rls.mjs
 */
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl } from "./lib/env.mjs";

loadEnv();
const sql = postgres(adminDatabaseUrl(process.env, process.env.DB_NAME || "together"), { max: 1, onnotice: () => {} });
let problems = 0;
try {
  const tables = await sql`
    select n.nspname as schema, c.relname as name, c.relrowsecurity as rls,
           pg_get_userbyid(c.relowner) as owner,
           (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
           has_table_privilege('together_app', c.oid, 'select, insert, update, delete') as app_access
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname in ('public', 'app')
     order by 1, 2`;
  for (const t of tables) {
    const issues = [];
    // A table the app role can't touch at all (e.g. migration bookkeeping) needs no policies.
    if (!t.rls && t.app_access) issues.push("RLS off, and the app role can use it");
    if (t.rls && t.policies === 0) issues.push("RLS on but no policy (nobody can use it)");
    if (t.owner === "together_app") issues.push("owned by the app role (owners bypass RLS)");
    if (issues.length) {
      problems++;
      console.log(`✗ ${t.schema}.${t.name}: ${issues.join("; ")}`);
    }
  }
  const [role] = await sql`select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = 'together_app'`;
  if (!role) console.log("! role together_app not found");
  else if (role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb) {
    problems++;
    console.log(`✗ together_app has elevated rights: ${JSON.stringify(role)}`);
  }
  console.log(problems ? `\n${problems} problem(s) in ${tables.length} tables` : `✓ ${tables.length} tables: RLS on wherever the app role has access, policies present, app role unprivileged`);
} finally {
  await sql.end();
}
process.exit(problems ? 1 : 0);
