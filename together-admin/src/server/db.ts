import "server-only";
import postgres from "postgres";
import { config } from "./env";

/**
 * TOGETHER ADMIN talks to the TOGETHER database with the owner connection
 * (the role that runs migrations), not as the app role: it reads across all
 * members and writes owner-only tables in the owner_admin schema, which the
 * app role (together_app) cannot even see. The connection string never
 * leaves the server.
 */
export type Sql = postgres.Sql<Record<string, never>>;
export type Tx = postgres.TransactionSql<Record<string, never>>;

const g = globalThis as unknown as { __togetherAdminSql?: Sql };

export function sql(): Sql {
  if (!g.__togetherAdminSql) {
    g.__togetherAdminSql = postgres(config().databaseUrl(), {
      max: 6,
      idle_timeout: 30,
      connect_timeout: 10,
      onnotice: () => {},
      connection: { application_name: "together-admin" },
    }) as Sql;
  }
  return g.__togetherAdminSql;
}

/** Runs fn in one transaction. */
export function tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql().begin((t) => fn(t as unknown as Tx)) as Promise<T>;
}

/** JSON parameter for jsonb columns. */
export const json = (v: unknown) => sql().json(v as postgres.JSONValue);

/** Removes the `count(*) over()` column that paged queries add to every row. */
export function dropTotal<T extends { total: number }>(rows: T[]): Omit<T, "total">[] {
  return rows.map((row) => {
    const copy: Partial<T> = { ...row };
    delete copy.total;
    return copy as Omit<T, "total">;
  });
}
