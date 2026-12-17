import "server-only";
import type { Tx } from "../db";

/**
 * Brute-force protection for the owner sign-in (password and 2FA code alike).
 *  - per client address: 5 failures within 15 minutes → locked for 15 minutes,
 *    doubling with every further lockout (30, 60, … up to 24 hours);
 *  - across all addresses: 25 failures within 15 minutes → sign-in paused for
 *    15 minutes, so a distributed attack can't keep guessing.
 * While locked, even the correct password is refused. The owner can lift a lock
 * from the server with: npm run admin:owner -- unlock
 */
export const LIMITS = { windowMin: 15, perIp: 5, global: 25, baseLockMin: 15, maxLockMin: 24 * 60 };

export type Lock = { locked: true; until: Date; scope: "ip" | "global" } | { locked: false };

export async function checkLock(t: Tx, ip: string): Promise<Lock> {
  const rows = await t<{ key: string; locked_until: Date }[]>`
    select key, locked_until from owner_admin.login_throttle
    where key in (${"ip:" + ip}, 'global') and locked_until > now()
    order by locked_until desc limit 1`;
  if (!rows[0]) return { locked: false };
  return { locked: true, until: rows[0].locked_until, scope: rows[0].key === "global" ? "global" : "ip" };
}

async function bump(t: Tx, key: string, max: number, escalate: boolean) {
  const [row] = await t<{ failures: number; lockouts: number }[]>`
    insert into owner_admin.login_throttle as l (key, failures, window_start, lockouts, updated_at)
    values (${key}, 1, now(), 0, now())
    on conflict (key) do update set
      lockouts = case when l.updated_at < now() - interval '24 hours' then 0 else l.lockouts end,
      failures = case when l.window_start < now() - make_interval(mins => ${LIMITS.windowMin}) then 1 else l.failures + 1 end,
      window_start = case when l.window_start < now() - make_interval(mins => ${LIMITS.windowMin}) then now() else l.window_start end,
      updated_at = now()
    returning failures, lockouts`;
  if (row.failures < max) return { lockedUntil: null as Date | null, left: max - row.failures };
  const minutes = escalate ? Math.min(LIMITS.baseLockMin * 2 ** row.lockouts, LIMITS.maxLockMin) : LIMITS.baseLockMin;
  const [locked] = await t<{ locked_until: Date }[]>`
    update owner_admin.login_throttle
    set locked_until = now() + make_interval(mins => ${minutes}), lockouts = lockouts + 1, failures = 0, window_start = now(), updated_at = now()
    where key = ${key} returning locked_until`;
  return { lockedUntil: locked.locked_until, left: 0 };
}

/** Records a failed attempt. Returns the new lock (if this attempt caused one) and attempts left for this address. */
export async function registerFailure(t: Tx, ip: string) {
  const own = await bump(t, "ip:" + ip, LIMITS.perIp, true);
  const all = await bump(t, "global", LIMITS.global, false);
  const lockedUntil = own.lockedUntil ?? all.lockedUntil;
  return { lockedUntil, scope: own.lockedUntil ? ("ip" as const) : all.lockedUntil ? ("global" as const) : null, attemptsLeft: own.left };
}

/** A successful sign-in clears this address's counter (the global window just runs out). */
export async function clearFailures(t: Tx, ip: string) {
  await t`delete from owner_admin.login_throttle where key = ${"ip:" + ip} and (locked_until is null or locked_until < now())`;
}
