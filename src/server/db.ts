import "server-only";
import postgres from "postgres";
import { env } from "./env";

/**
 * One connection pool per server process, as the role `together_app` (no
 * superuser, no BYPASSRLS). Every query runs inside a transaction that tells
 * PostgreSQL who is asking, so Row Level Security applies:
 *
 *   asUser(userId, tx => …)   a signed-in member (RLS sees app.uid())
 *   asGuest(tx => …)          nobody signed in
 *   asSystem(tx => …)         sign-up/sign-in, webhooks, maintenance only
 *
 * Values are always passed as parameters (tagged templates), never concatenated,
 * so SQL injection is not possible through user input.
 */
type Pool = postgres.Sql<Record<string, never>>;
export type Tx = postgres.TransactionSql<Record<string, never>>;

const globalForDb = globalThis as unknown as { __togetherSql?: Pool };

export function pool(): Pool {
  if (!globalForDb.__togetherSql) {
    globalForDb.__togetherSql = postgres(env.databaseUrl, {
      max: env.dbPoolMax,
      idle_timeout: 30,
      connect_timeout: 10,
      onnotice: () => {},
      connection: { application_name: "together-app" },
    }) as Pool;
  }
  return globalForDb.__togetherSql;
}

type Mode = "user" | "system" | "guest";

async function run<T>(mode: Mode, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const result = await pool().begin(async (tx) => {
    await tx`select set_config('app.user_id', ${userId ?? ""}, true), set_config('app.ctx', ${mode === "guest" ? "anon" : mode}, true)`;
    return fn(tx as Tx);
  });
  return result as T;
}

export const asUser = <T>(userId: string, fn: (tx: Tx) => Promise<T>) => run("user", userId, fn);
export const asGuest = <T>(fn: (tx: Tx) => Promise<T>) => run("guest", null, fn);
export const asSystem = <T>(fn: (tx: Tx) => Promise<T>, actingUserId: string | null = null) => run("system", actingUserId, fn);

/** Runs as the member when signed in, as a guest otherwise. */
export const asViewer = <T>(userId: string | null | undefined, fn: (tx: Tx) => Promise<T>) =>
  userId ? asUser(userId, fn) : asGuest(fn);

export const json = (value: unknown) => pool().json(value as postgres.JSONValue);
