import "server-only";
import type { NextRequest } from "next/server";
import { z, ZodError } from "zod";
import { ApiError, forbidden, unauthorized, badRequest } from "./errors";
import { loadSession, SESSION_COOKIE, type SessionUser } from "./auth";
import { asUser, type Tx } from "./db";
import { rateLimit, type LimitName } from "./rate-limit";
import { env } from "./env";
import { hmac } from "./crypto";
import { reportError } from "./report";
import { enforcePlatform } from "./platform";
import "./zod-messages";

type AuthLevel = "none" | "user" | "member" | "staff" | "admin";

export type HandlerCtx<B, A extends AuthLevel> = {
  req: NextRequest;
  user: A extends "none" ? SessionUser | null : SessionUser;
  params: Record<string, string>;
  body: B;
  query: URLSearchParams;
  ipHash: string;
  /** Runs queries as the signed-in member (RLS applies). */
  db: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;
};

type Options<S extends z.ZodType | undefined, A extends AuthLevel> = {
  auth?: A;
  body?: S;
  limit?: LimitName | LimitName[];
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * The client's address, used only (hashed) for rate limits and consent records.
 * Each proxy appends the address it saw to X-Forwarded-For, so the trustworthy
 * entry is counted from the right: TRUSTED_PROXY_HOPS (default 1 = one reverse
 * proxy such as nginx, Caddy or a load balancer). Entries further left are
 * written by the client and can be forged, so they're ignored. Without a proxy,
 * Next.js fills in the socket address. See DEPLOYMENT.md.
 *
 * Hosts behind a CDN that sets its own client header can name it in
 * CLIENT_IP_HEADER instead (Render is served through Cloudflare, which always
 * overwrites CF-Connecting-IP: CLIENT_IP_HEADER=cf-connecting-ip). Only name a
 * header your host sets itself; a header the visitor could send is forgeable.
 */
let ipSourceLogged = false;
export function clientIp(req: NextRequest): string {
  const named = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
  const fromHeader = named ? req.headers.get(named)?.split(",")[0]?.trim() : undefined;
  const hops = Math.max(1, Math.floor(Number(process.env.TRUSTED_PROXY_HOPS)) || 1);
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!ipSourceLogged && process.env.NODE_ENV === "production") {
    // Once per process, without any address: shows in the host's log which source rate limits use.
    ipSourceLogged = true;
    console.log(`[proxy] client address from ${fromHeader ? named : chain.length ? `x-forwarded-for (${chain.length} entries, ${hops} trusted hop${hops > 1 ? "s" : ""})` : "the socket"}${named && !fromHeader ? ` (${named} was not present)` : ""}`);
  }
  if (fromHeader) return fromHeader;
  return chain[Math.max(0, chain.length - hops)] || req.headers.get("x-real-ip")?.trim() || "local";
}

/** Blocks cross-site form/fetch submissions (CSRF) on state-changing requests. */
function checkOrigin(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin) {
    let o: URL;
    try {
      o = new URL(origin);
    } catch {
      throw forbidden("Invalid request origin.");
    }
    const allowed = new Set([new URL(env.appUrl).host, host].filter(Boolean));
    if (!allowed.has(o.host)) throw forbidden("Cross-site requests are not allowed.");
    return;
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw forbidden("Cross-site requests are not allowed.");
}

export function errorResponse(e: unknown, req?: Request): Response {
  if (e instanceof ApiError) {
    const headers: Record<string, string> = {};
    const retry = (e as ApiError & { retryAfter?: number }).retryAfter;
    if (retry) headers["Retry-After"] = String(retry);
    return Response.json({ error: { code: e.code, message: e.message, fields: e.fields } }, { status: e.status, headers });
  }
  if (e instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of e.issues) {
      const key = issue.path.join(".") || "_";
      if (!fields[key]) fields[key] = issue.message;
    }
    const first = e.issues[0]?.message ?? "Invalid input.";
    return Response.json({ error: { code: "validation", message: first, fields } }, { status: 400 });
  }
  const pg = e as { code?: string; constraint_name?: string; message?: string };
  if (process.env.NODE_ENV !== "production" && pg?.code && /^(23|22|42)/.test(pg.code)) {
    console.warn(`[api] database rejected the request (${pg.code}${pg.constraint_name ? ` ${pg.constraint_name}` : ""}): ${pg.message}`);
  }
  if (pg?.code === "23505") {
    return Response.json({ error: { code: "conflict", message: "That already exists." } }, { status: 409 });
  }
  if (pg?.code === "23514" || pg?.code === "22P02" || pg?.code === "23503") {
    return Response.json({ error: { code: "bad_request", message: "Some of the data is not valid." } }, { status: 400 });
  }
  if (pg?.code === "42501") {
    return Response.json({ error: { code: "forbidden", message: "You don't have permission to do that." } }, { status: 403 });
  }
  if (req) void reportError(e, { path: new URL(req.url).pathname, method: req.method, type: "api" });
  else console.error("[api] unexpected error:", e);
  return Response.json({ error: { code: "server_error", message: "Something went wrong on our side. Please try again." } }, { status: 500 });
}

export function handler<S extends z.ZodType | undefined = undefined, A extends AuthLevel = "member">(
  opts: Options<S, A>,
  fn: (c: HandlerCtx<S extends z.ZodType ? z.infer<S> : undefined, A>) => Promise<unknown>,
) {
  const auth = (opts.auth ?? "member") as AuthLevel;
  return async (req: NextRequest, context?: { params?: Promise<Record<string, string>> }) => {
    try {
      checkOrigin(req);
      // Maintenance mode and feature flags set by the owner in TOGETHER ADMIN.
      await enforcePlatform(req.method, req.nextUrl.pathname);
      const user = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
      const write = !SAFE_METHODS.has(req.method);

      if (auth !== "none") {
        if (!user) throw unauthorized();
        if (auth !== "user" && !user.onboarded) throw forbidden("Finish setting up your profile first.");
        if (write && user.status === "suspended" && auth !== "user") {
          const until = user.suspendedUntil ? new Date(user.suspendedUntil).toLocaleDateString("en-GB") : "further notice";
          throw forbidden(`Your account is suspended until ${until}. You can still read, but not post or message.`);
        }
        if (auth === "staff" && user.role !== "admin" && user.role !== "moderator") throw forbidden("Staff only.");
        if (auth === "admin" && user.role !== "admin") throw forbidden("Administrators only.");
      }

      const ipHash = hmac(clientIp(req)).slice(0, 24);
      if (write) await rateLimit("general", user?.id ?? ipHash);
      if (opts.limit) {
        for (const name of Array.isArray(opts.limit) ? opts.limit : [opts.limit]) {
          await rateLimit(name, user?.id ?? ipHash);
        }
      }

      let body: unknown = undefined;
      if (opts.body) {
        let raw: unknown;
        try {
          raw = await req.json();
        } catch {
          throw badRequest("The request body must be JSON.");
        }
        body = (opts.body as z.ZodType).parse(raw);
      }

      const params = (await context?.params) ?? {};
      const result = await fn({
        req,
        user: user as never,
        params,
        body: body as never,
        query: req.nextUrl.searchParams,
        ipHash,
        db: <T,>(f: (tx: Tx) => Promise<T>) => {
          if (!user) throw unauthorized();
          return asUser(user.id, f);
        },
      });
      if (result instanceof Response) return result;
      return Response.json(result ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return errorResponse(e, req);
    }
  };
}

/** Members under 16 need a parent's consent before using social features. */
export function requireGuardianConsent(user: SessionUser) {
  if (user.needsGuardian) {
    throw forbidden("Your parent or guardian needs to confirm your account first. We sent them an e-mail.");
  }
}
