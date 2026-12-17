#!/usr/bin/env node
// Starts the built admin (npm run admin:build first). Listens on 127.0.0.1:3100 unless
// HOST/PORT say otherwise (a host such as Render sets PORT and needs HOST=0.0.0.0).
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const next = path.resolve(dir, "..", "node_modules", "next", "dist", "bin", "next");
const host = process.env.HOST || "127.0.0.1";
const port = process.env.PORT || "3100";
if (!(process.env.ADMIN_URL || "").startsWith("https://") && host !== "127.0.0.1" && host !== "localhost") {
  console.warn("[admin] Warning: ADMIN_URL is not https. In production the admin refuses to sign anyone in without https.");
}
const child = spawn(process.execPath, [next, "start", "-H", host, "-p", port], { cwd: dir, stdio: "inherit", env: { ...process.env, NODE_ENV: "production" } });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
