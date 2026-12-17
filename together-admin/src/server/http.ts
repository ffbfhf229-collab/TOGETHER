import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { config, ConfigError } from "./env";
import { sql, tx } from "./db";
import { authEvent } from "./audit";
import { cookieName, csrfValid, loadSession, type Session } from "./auth/session";

/**
 * Every admin API route goes through ownerRoute(): IP allow-list, same-origin
 * check and CSRF token for writes, a valid owner session (checked in the
 * database on every request), a per-session rate limit, JSON-only bodies
 * validated with zod, and no-store responses. Nothing here trusts a role, flag
 * or identity sent by the browser.
 */
export class AdminError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  extra?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.extra = extra;
  }
}

export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const MAX_BODY = 64 * 1024;

export function ipFromHeaders(h: Headers): string {
  const c = config();
  const named = c.clientIpHeader ? h.get(c.clientIpHeader)?.split(",")[0]?.trim() : undefined;
  if (named) return named.slice(0, 64);
  const chain = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return (chain[Math.max(0, chain.length - c.trustedProxyHops)] || h.get("x-real-ip")?.trim() || "direct").slice(0, 64);
}
export const clientIp = (req: NextRequest) => ipFromHeaders(req.headers);

export const userAgent = (req: NextRequest) => (req.headers.get("user-agent") ?? "").slice(0, 300);

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store, max-age=0" } });
}

export function errorResponse(e: unknown) {
  if (e instanceof AdminError) {
    const res = json({ error: { code: e.code, message: e.message, fields: e.fields, ...e.extra } }, e.status);
    if (e.status === 429 && typeof e.extra?.retryAfter === "number") res.headers.set("Retry-After", String(e.extra.retryAfter));
    return res;
  }
  if (e instanceof ConfigError) {
    console.error("[admin] configuration:", e.message);
    return json({ error: { code: "not_configured", message: e.message } }, 500);
  }
  if (e instanceof z.ZodError) return json({ error: { code: "invalid", message: "Invalid request.", fields: fieldsOf(e) } }, 400);
  const code = (e as { code?: unknown })?.code;
  // Database rejections of bad input (check/format/unique) are the caller's mistake, not a crash.
  if (code === "23514" || code === "22P02" || code === "22001") return json({ error: { code: "invalid", message: "The database refused this value." } }, 400);
  if (code === "23505") return json({ error: { code: "duplicate", message: "This already exists." } }, 409);
  console.error("[admin] unexpected error:", e instanceof Error ? e.message : String(e), typeof code === "string" ? `(code ${code})` : "");
  return json({ error: { code: "server_error", message: "Something went wrong on the server. The details are in the admin server log." } }, 500);
}

/** Cross-site requests are refused outright; Origin must be this admin's origin. */
export function checkSameOrigin(req: NextRequest) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") throw new AdminError(403, "cross_site", "Cross-site requests are not allowed.");
  const origin = req.headers.get("origin");
  if (!origin) throw new AdminError(403, "origin_required", "This request must come from the admin page.");
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    throw new AdminError(403, "bad_origin", "Invalid origin.");
  }
  const c = config();
  const expected = c.adminUrl ? new URL(c.adminUrl).origin : null;
  if (expected && o.origin === expected) return;
  if (!c.production && o.host === req.headers.get("host")) return;
  throw new AdminError(403, "bad_origin", "Requests must come from the admin page.");
}

/** Optional allow-list (ADMIN_ALLOWED_IPS, comma-separated exact addresses). */
export async function ensureIpAllowed(ip: string, req: NextRequest) {
  const allowed = config().allowedIps;
  if (!allowed.length || allowed.includes(ip)) return;
  await tx((t) => authEvent(t, "ip_denied", { ip, userAgent: userAgent(req), detail: { path: req.nextUrl.pathname } })).catch(() => {});
  throw new AdminError(403, "ip_denied", "Access from this network is not allowed.");
}

// Small in-memory limiter per session/address (single admin process).
const buckets = new Map<string, { count: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs = 60_000) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
    return;
  }
  if (++b.count > max) {
    const retryAfter = Math.ceil((b.reset - now) / 1000);
    throw new AdminError(429, "rate_limited", `Too many requests. Try again in ${retryAfter} s.`, undefined, { retryAfter });
  }
}

function fieldsOf(err: z.ZodError) {
  const out: Record<string, string> = {};
  for (const i of err.issues) {
    const k = i.path.join(".") || "_";
    if (!out[k]) out[k] = i.message;
  }
  return out;
}

export async function readJson<T>(req: NextRequest, schema: z.ZodType<T>): Promise<T> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new AdminError(415, "json_required", "Send the request as JSON.");
  }
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw new AdminError(413, "too_large", "The request is too large.");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new AdminError(413, "too_large", "The request is too large.");
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new AdminError(400, "bad_json", "The request body is not valid JSON.");
  }
  const r = schema.safeParse(data);
  if (!r.success) throw new AdminError(400, "invalid", "Please check the highlighted fields.", fieldsOf(r.error));
  return r.data;
}

/** Raw upload body (images). Size is checked before and while reading; the type is decided later from the bytes. */
export async function readBinary(req: NextRequest, max: number): Promise<Buffer> {
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new AdminError(413, "too_large", "The file is too large.");
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw new AdminError(413, "too_large", "The file is too large.");
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/** An image read from the database, for the owner's browser only. */
export const imageResponse = (a: { mime: string; data: Buffer }) =>
  new Response(new Uint8Array(a.data), { headers: { "Content-Type": a.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });

function parseQuery<T>(req: NextRequest, schema: z.ZodType<T>): T {
  const r = schema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!r.success) throw new AdminError(400, "invalid", "Invalid filter.", fieldsOf(r.error));
  return r.data;
}

export type OwnerCtx<B, Q> = {
  req: NextRequest;
  params: Record<string, string>;
  body: B;
  query: Q;
  session: Session;
  adminId: string;
  ip: string;
  ua: string;
};

type RouteContext = { params: Promise<Record<string, string>> };

export function ownerRoute<B = undefined, Q = undefined>(
  opts: { body?: z.ZodType<B>; query?: z.ZodType<Q>; limit?: number },
  fn: (c: OwnerCtx<B, Q>) => Promise<unknown>,
) {
  return async (req: NextRequest, context: RouteContext) => {
    try {
      const ip = clientIp(req);
      const ua = userAgent(req);
      await ensureIpAllowed(ip, req);
      const write = !SAFE_METHODS.has(req.method);
      if (write) checkSameOrigin(req);
      const background = req.headers.get("x-admin-background") === "1";
      const session = await loadSession(req.cookies.get(cookieName())?.value, { touch: !background, userAgent: ua, ip });
      if (!session || session.stage !== "active") throw new AdminError(401, "unauthorized", "Your session has ended. Sign in again.");
      if (write && !csrfValid(session.id, req.headers.get("x-csrf-token"))) throw new AdminError(403, "csrf", "The security token is missing or out of date. Reload the page.");
      rateLimit(`s:${session.id}`, config().sessionRateLimit);
      // A route's own, tighter limit counts only that route (ids folded, so /x/<uuid> is one route).
      if (opts.limit) rateLimit(`s:${session.id}:${req.method} ${req.nextUrl.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")}`, opts.limit);
      const [owner] = await sql()<{ admin_id: string }[]>`select admin_id from owner_admin.owner where id = 1`;
      if (!owner) throw new AdminError(401, "unauthorized", "Sign in again.");
      const body = opts.body ? await readJson(req, opts.body) : (undefined as B);
      const query = opts.query ? parseQuery(req, opts.query) : (undefined as Q);
      const params = (await context?.params) ?? {};
      const result = await fn({ req, params, body, query, session, adminId: owner.admin_id, ip, ua });
      return result instanceof Response ? result : json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Routes that work without a session (sign-in steps). Same origin, IP and JSON rules. */
export function publicRoute<B>(opts: { body?: z.ZodType<B> }, fn: (c: { req: NextRequest; body: B; ip: string; ua: string }) => Promise<Response>) {
  return async (req: NextRequest) => {
    try {
      const ip = clientIp(req);
      await ensureIpAllowed(ip, req);
      if (!SAFE_METHODS.has(req.method)) checkSameOrigin(req);
      rateLimit(`ip:${ip}:auth`, 30);
      const body = opts.body ? await readJson(req, opts.body) : (undefined as B);
      return await fn({ req, body, ip, ua: userAgent(req) });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export const notFound = (what = "Not found.") => new AdminError(404, "not_found", what);
export const badRequest = (msg: string, fields?: Record<string, string>) => new AdminError(400, "invalid", msg, fields);
export const conflict = (msg: string, code = "conflict") => new AdminError(409, code, msg);

/** Common zod pieces. */
export const zReason = z.string().trim().min(3, "Give a reason (at least 3 characters).").max(1000);
export const zUuid = z.uuid("Invalid ID.");
