// Isolated local UI/API QA server. Never points at the product database or providers.
import { spawn, execFileSync } from "node:child_process";
import { loadEnv, adminDatabaseUrl } from "../scripts/lib/env.mjs";
import { startEmbeddedPostgres, migrate } from "../scripts/lib/database.mjs";
import postgres from "postgres";

loadEnv();
if (process.env.DATABASE_MODE === "external") throw new Error("Redesign QA requires embedded PostgreSQL.");
const dbName = "together_redesign_test";
const db = await startEmbeddedPostgres(process.env);
await migrate({ ...process.env, DB_NAME: dbName });
const database = new URL(process.env.DATABASE_URL);
database.pathname = `/${dbName}`;
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", process.env.REDESIGN_PRODUCTION === "1" ? "start" : "dev", "-H", "127.0.0.1", "-p", "3198"], {
  stdio: "inherit",
  windowsHide: true,
  env: { ...process.env, DB_NAME: dbName, DATABASE_URL: database.href, APP_URL: "http://127.0.0.1:3198", AUTH_PROVIDER: "local", MAIL_TRANSPORT: "outbox", SMTP_HOST: "", GMAIL_USER: "", GMAIL_APP_PASSWORD: "", STORAGE_DRIVER: "local", CLOUDINARY_URL: "", CLOUDINARY_CLOUD_NAME: "", TOGETHER_DISABLE_MAINTENANCE: "1", NEXT_TELEMETRY_DISABLED: "1", ADMIN_DASHBOARD_URL: "http://127.0.0.1:3100", STRIPE_SECRET_KEY: "sk_test_e2e_dummy_key_not_used_for_network", STRIPE_WEBHOOK_SECRET: "whsec_e2e_" + "x".repeat(24), STRIPE_PRICE_PLUS: "price_e2e_plus", STRIPE_PRICE_MASTER: "price_e2e_master", STRIPE_PRICE_CLUB: "price_e2e_club" },
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  if (process.platform === "win32") {
    try { execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true }); } catch { /* Already stopped. */ }
  } else child.kill("SIGTERM");
  const root = postgres(adminDatabaseUrl(process.env, "postgres"), { max: 1 });
  try { await root.unsafe(`drop database if exists "${dbName}" with (force)`); } finally { await root.end(); }
  if (db && !db.reused) await db.stop();
  process.exit();
}
for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(signal, () => void stop());
child.on("exit", () => { if (!stopping) void stop(); });
