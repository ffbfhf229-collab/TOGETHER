import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "./env";
import { ipFromHeaders } from "./http";
import { cookieName, csrfToken, loadSession } from "./auth/session";
import { sessionInfo } from "./auth/login";
import { authEvent } from "./audit";
import { tx } from "./db";

/**
 * Server-side checks for pages. The proxy only redirects requests without a
 * cookie; the real decision (valid, active, not idle, same browser) is made here
 * against the database, on every page render.
 */
async function requestInfo() {
  const h = await headers();
  return { ip: ipFromHeaders(h), ua: (h.get("user-agent") ?? "").slice(0, 300) };
}

export async function ipDenied(): Promise<boolean> {
  const { ip, ua } = await requestInfo();
  const allowed = config().allowedIps;
  if (!allowed.length || allowed.includes(ip)) return false;
  await tx((t) => authEvent(t, "ip_denied", { ip, userAgent: ua, detail: { path: "page" } })).catch(() => {});
  return true;
}

export async function currentSession() {
  const { ip, ua } = await requestInfo();
  const jar = await cookies();
  return loadSession(jar.get(cookieName())?.value, { touch: true, userAgent: ua, ip });
}

/** For console pages: an active owner session or a redirect to /login. */
export async function requirePageSession() {
  const session = await currentSession();
  if (!session || session.stage !== "active") redirect("/login");
  return { info: await sessionInfo(session), csrf: csrfToken(session.id) };
}
