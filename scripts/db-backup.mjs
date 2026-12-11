#!/usr/bin/env node
// Exports every table of the TOGETHER database to JSON files (one per table)
// in <TOGETHER>/_backup/db-<timestamp>/. Run before risky changes:
//   npm run db:backup
// The database (TOGETHER or `npm run db:start`) must be running.
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl, ROOT_DIR } from "./lib/env.mjs";

const env = loadEnv();
if (!env) {
  console.error("04_APP/.env.local not found. Run START_TOGETHER.bat once first.");
  process.exit(1);
}
const sql = postgres(adminDatabaseUrl(process.env, process.env.DB_NAME || "together"), { max: 1, onnotice: () => {} });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = path.join(ROOT_DIR, "_backup", `db-${stamp}`);
try {
  fs.mkdirSync(dir, { recursive: true });
  const tables = await sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`;
  let total = 0;
  for (const { table_name } of tables) {
    const rows = await sql.unsafe(`select * from public."${table_name.replace(/"/g, '""')}"`);
    fs.writeFileSync(path.join(dir, `${table_name}.json`), JSON.stringify(rows, null, 1));
    total += rows.length;
  }
  console.log(`✓ ${tables.length} tables, ${total} rows → ${dir}`);
  console.log("  Uploaded files live in the storage folder (see STORAGE_DIR); copy it too for a full backup.");
} catch (e) {
  console.error("✗ Backup failed: " + e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
