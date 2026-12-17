import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every request:
 *  - a strict Content Security Policy with a fresh nonce (Next.js adds the
 *    nonce to its own scripts; no inline script runs without it);
 *  - page requests without a session cookie go straight to /login. This is
 *    only a shortcut: the console layout and every API route check the
 *    session in the database, so a forged cookie gets nothing.
 */
const COOKIES = ["__Host-tga_session", "tga_session"];
const PUBLIC_PAGES = new Set(["/login"]);
// The Shop's own artwork (public/assets/shop/ in the member app) is previewed from the member app.
const MAIN_APP_ORIGIN = (() => {
  try { return new URL(process.env.ADMIN_MAIN_APP_URL || process.env.APP_URL || "http://127.0.0.1:3000").origin; } catch { return ""; }
})();

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== "production";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${MAIN_APP_ORIGIN ? ` ${MAIN_APP_ORIGIN}` : ""}`,
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    ...((process.env.ADMIN_URL || "").startsWith("https://") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const path = request.nextUrl.pathname;
  const isPage = !path.startsWith("/api/");
  if (isPage && !PUBLIC_PAGES.has(path) && !COOKIES.some((c) => request.cookies.has(c))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const res = NextResponse.redirect(url);
    res.headers.set("Content-Security-Policy", csp);
    return res;
  }

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|fonts/|favicon\\.ico|icon\\.svg).*)"],
};
