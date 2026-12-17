#!/usr/bin/env node
// Starts the database (embedded PostgreSQL, migrated) and a dev server for the
// browser tests. E-mail always goes to the outbox here: tests never send mail.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadEnv, APP_DIR, dataDir } from "../../scripts/lib/env.mjs";
import { startEmbeddedPostgres, migrate } from "../../scripts/lib/database.mjs";

const portArg = process.argv.indexOf("--port");
const PORT = Number(portArg > 0 ? process.argv[portArg + 1] : (process.env.UI_PORT ?? 3198));
const BASE = `http://127.0.0.1:${PORT}`;
// --db NAME runs against a separate database, so trying things out never touches real members.
const dbArg = process.argv.indexOf("--db");
const DB = dbArg > 0 ? process.argv[dbArg + 1] : null;

if (!loadEnv()) {
  console.error("Run START_TOGETHER.bat (or npm run together) once first, so 04_APP/.env.local exists.");
  process.exit(1);
}
if (DB) {
  if (!/^together_[a-z_]+$/.test(DB) || process.env.DATABASE_MODE === "external") {
    console.error("--db needs the embedded database and a name like together_preview.");
    process.exit(1);
  }
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${DB}`;
  Object.assign(process.env, { DB_NAME: DB, DATABASE_URL: url.href, STORAGE_DRIVER: "local", CLOUDINARY_URL: "", CLOUDINARY_CLOUD_NAME: "" });
}
const db = await startEmbeddedPostgres(process.env);
await migrate(process.env, { log: () => {} });

fs.mkdirSync(path.join(dataDir(process.env), "logs"), { recursive: true });
const log = fs.createWriteStream(path.join(dataDir(process.env), "logs", "ui-test-server.log"));
const nextBin = path.join(APP_DIR, "node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [nextBin, "dev", "-p", String(PORT), "-H", "127.0.0.1"], {
  cwd: APP_DIR,
  env: {
    ...process.env,
    APP_URL: BASE,
    MAIL_TRANSPORT: "outbox",
    SMTP_HOST: "",
    GMAIL_USER: "",
    GMAIL_APP_PASSWORD: "",
    TOGETHER_DISABLE_MAINTENANCE: "1",
    NEXT_TELEMETRY_DISABLED: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
const keep = (d) => {
  log.write(d);
  output = (output + d).slice(-4000);
  if (output.includes("Another next dev server is already running")) {
    console.error("Another TOGETHER dev server is running in this folder. Stop it first, or run the tests against it with UI_BASE_URL=http://127.0.0.1:3000.");
    process.exit(1);
  }
};
server.stdout.on("data", keep);
server.stderr.on("data", keep);

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  server.kill();
  if (db && !db.reused) await db.stop().catch(() => {});
  process.exit(code);
}
server.on("exit", (code) => {
  if (!stopping) {
    console.error(`The test server exited (${code}). See data/logs/ui-test-server.log`);
    void stop(1);
  }
});
for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(sig, () => void stop(0));
