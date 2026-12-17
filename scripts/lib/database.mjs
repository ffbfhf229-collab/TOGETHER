// Starts the bundled PostgreSQL server and applies migrations.
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import postgres from "postgres";
import { APP_DIR, APP_ROLE, adminDatabaseUrl, appDatabaseUrl, dataDir } from "./env.mjs";
import { importPlacesIfNeeded } from "./places.mjs";

const MIGRATIONS_DIR = path.join(APP_DIR, "db", "migrations");
export { APP_ROLE };

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
    socket.setTimeout(800, () => { socket.destroy(); resolve(false); });
  });
}

async function canConnect(url) {
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await sql`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function embeddedBinaries() {
  return import(`@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`);
}

/**
 * Windows only. When a test runner force-kills the process tree, PostgreSQL
 * 18's I/O worker can outlive its server and keep the listening socket, so the
 * port looks busy but nothing answers. Stops only worker processes
 * (--forkchild) of this project's bundled postgres.exe whose server process is
 * gone; a running server and any other PostgreSQL are never touched.
 * Returns how many were stopped.
 */
async function stopOrphanedWorkers() {
  if (process.platform !== "win32") return 0;
  let binDir;
  try {
    binDir = path.dirname((await embeddedBinaries()).postgres);
  } catch {
    return 0;
  }
  const script = [
    `$bin = '${binDir.replace(/'/g, "''")}'`,
    `Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" | Where-Object {`,
    // PostgreSQL runs with a restricted token, so ExecutablePath can be empty; the command line starts with
    // the executable (written with forward slashes by embedded-postgres).
    `  $exe = if ($_.ExecutablePath) { $_.ExecutablePath } else { "$($_.CommandLine)".TrimStart([char]34) }`,
    `  $exe = $exe.Replace([char]47, [char]92)`,
    `  $exe.StartsWith($bin, [StringComparison]::OrdinalIgnoreCase) -and`,
    `  $_.CommandLine -match '--forkchild' -and -not (Get-Process -Id $_.ParentProcessId -ErrorAction SilentlyContinue)`,
    `} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`,
  ].join("\n");
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 20000 });
  return (r.stdout ?? "").split(/\s+/).filter(Boolean).length;
}

/**
 * Starts the embedded PostgreSQL 18 server (data in DATA_DIR/postgres).
 * Returns a handle with stop(), or null when an instance is already running.
 */
export async function startEmbeddedPostgres(env, { onLog } = {}) {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const port = Number(env.DB_PORT || 54329);
  const dir = path.join(dataDir(env), "postgres");
  const adminUrl = adminDatabaseUrl(env);

  if (await portInUse(port)) {
    if (await canConnect(adminUrl)) return { reused: true, stop: async () => {} };
    // Busy but silent: a leftover worker of a killed run may still hold the socket.
    if ((await stopOrphanedWorkers()) > 0) {
      await new Promise((r) => setTimeout(r, 1000));
      if (!(await portInUse(port))) onLog?.(`Stopped a leftover PostgreSQL worker that held port ${port}.`);
    }
  }
  if (await portInUse(port)) {
    if (await canConnect(adminUrl)) return { reused: true, stop: async () => {} };
    throw Object.assign(new Error(`Port ${port} is used by another program.`), {
      hint: `Close the program that uses port ${port}, or set another DB_PORT in 04_APP/.env.local.`,
    });
  }

  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: env.DB_SUPERUSER_PASSWORD,
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale-provider=builtin", "--builtin-locale=C.UTF-8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "max_connections=60"],
    onLog: (m) => onLog?.(String(m)),
    onError: (m) => onLog?.(String(m)),
  });

  const fresh = !fs.existsSync(path.join(dir, "PG_VERSION"));
  if (fresh) await pg.initialise();
  // A previous run that was killed may leave a stale lock file behind.
  const pid = path.join(dir, "postmaster.pid");
  if (fs.existsSync(pid)) {
    try { fs.unlinkSync(pid); } catch { /* still running: start() will report it */ }
  }
  await pg.start();

  // Shut down cleanly with pg_ctl (embedded-postgres itself force-kills on Windows).
  const stop = async () => {
    try {
      const bins = await embeddedBinaries();
      spawnSync(bins.pg_ctl, ["stop", "-D", dir, "-m", "fast", "-w", "-t", "20"], { stdio: "ignore", timeout: 25000 });
    } catch { /* fall back to the library's stop */ }
    await pg.stop().catch(() => {});
  };
  return { reused: false, fresh, stop };
}

function checksum(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * Creates the database and the application role if needed, then applies every
 * migration in db/migrations that has not run yet, each in its own transaction.
 */
export async function migrate(env, { log = () => {} } = {}) {
  const dbName = env.DB_NAME || "together";
  if (env.DATABASE_MODE !== "external") {
    const root = postgres(adminDatabaseUrl(env, "postgres"), { max: 1, onnotice: () => {} });
    try {
      const [exists] = await root`select 1 from pg_database where datname = ${dbName}`;
      if (!exists) {
        await root.unsafe(`create database "${dbName.replace(/"/g, "")}"`);
        log(`created database ${dbName}`);
      }
    } finally {
      await root.end({ timeout: 2 });
    }
  }

  const url = env.DATABASE_MODE === "external" ? adminDatabaseUrl(env) : adminDatabaseUrl(env, dbName);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const applied = [];
  try {
    const appPassword = env.DB_APP_PASSWORD;
    if (!appPassword || appPassword.length < 16) throw new Error("DB_APP_PASSWORD must be set (16+ characters).");
    const [role] = await sql`select rolsuper, rolbypassrls from pg_roles where rolname = ${APP_ROLE}`;
    const quoted = appPassword.replace(/'/g, "''");
    if (!role) {
      await sql.unsafe(`create role ${APP_ROLE} login nosuperuser nobypassrls nocreatedb nocreaterole password '${quoted}'`);
      log(`created role ${APP_ROLE}`);
    } else {
      // Changing SUPERUSER or BYPASSRLS at all needs a superuser, which hosted database owners
      // (Neon, Supabase, Render) are not: only touch them when they are wrong. Checked again below.
      const fix = role.rolsuper || role.rolbypassrls ? " nosuperuser nobypassrls" : "";
      await sql.unsafe(`alter role ${APP_ROLE} login${fix} password '${quoted}'`);
    }
    if (env.DATABASE_MODE !== "external") {
      await sql.unsafe(`grant connect on database "${dbName}" to ${APP_ROLE}`);
    }

    await sql`
      create table if not exists public.schema_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )`;
    await sql.unsafe(`revoke all on public.schema_migrations from ${APP_ROLE}`);

    const done = new Map((await sql`select name, checksum from public.schema_migrations`).map((r) => [r.name, r.checksum]));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      // Editors on Windows may save a byte-order mark, which PostgreSQL rejects as a syntax error.
      const text = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8").replace(/^\uFEFF/, "");
      const sum = checksum(text);
      if (done.has(file)) {
        if (done.get(file) !== sum) log(`warning: ${file} changed after it was applied (not re-run)`);
        continue;
      }
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`insert into public.schema_migrations (name, checksum) values (${file}, ${sum})`;
      });
      applied.push(file);
      log(`applied ${file}`);
    }

    await importPlacesIfNeeded(sql, log);

    const [check] = await sql`select rolsuper, rolbypassrls from pg_roles where rolname = ${APP_ROLE}`;
    if (check.rolsuper || check.rolbypassrls) {
      throw new Error(`${APP_ROLE} must not be a superuser or bypass RLS.`);
    }
  } finally {
    await sql.end({ timeout: 2 });
  }
  return applied;
}

/** Connects as the application role, the way the app does, and checks RLS is on. */
export async function checkAppConnection(env) {
  const sql = postgres(appDatabaseUrl(env), { max: 1, connect_timeout: 15, onnotice: () => {} });
  try {
    const [row] = await sql`
      select current_user as role,
             (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as privileged,
             (select count(*)::int from pg_tables where schemaname = 'public' and rowsecurity) as rls_tables,
             (select count(*)::int from public.interests) as interests,
             version() as version`;
    return row;
  } finally {
    await sql.end({ timeout: 2 });
  }
}
