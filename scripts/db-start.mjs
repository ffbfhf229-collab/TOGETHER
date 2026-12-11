#!/usr/bin/env node
// Runs only the bundled PostgreSQL server (for `npm run dev` workflows).
import { loadEnv } from "./lib/env.mjs";
import { startEmbeddedPostgres, migrate } from "./lib/database.mjs";

const env = loadEnv();
if (!env) {
  console.error("04_APP/.env.local not found. Run START_TOGETHER.bat once first.");
  process.exit(1);
}
const db = await startEmbeddedPostgres(process.env);
await migrate(process.env, { log: (m) => console.log("  " + m) });
console.log(`✓ PostgreSQL running on 127.0.0.1:${process.env.DB_PORT || 54329}${db.reused ? " (already running)" : ""}. Ctrl+C to stop.`);
const stop = async () => { await db.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
