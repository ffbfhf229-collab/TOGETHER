#!/usr/bin/env node
// Applies pending migrations (the launcher does this automatically).
// With the embedded database, TOGETHER (or `npm run db:start`) must be running.
import { loadEnv } from "./lib/env.mjs";
import { migrate } from "./lib/database.mjs";

const env = loadEnv();
if (!env) {
  console.error("04_APP/.env.local not found. Run START_TOGETHER.bat once first.");
  process.exit(1);
}
try {
  const applied = await migrate(process.env, { log: (m) => console.log("  " + m) });
  console.log(applied.length ? `✓ ${applied.length} migration(s) applied` : "✓ Database schema is up to date");
} catch (e) {
  console.error("✗ " + e.message);
  process.exit(1);
}
