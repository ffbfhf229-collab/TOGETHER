import { NextResponse, type NextRequest } from "next/server";

/**
 * Tells server layouts which page was asked for, so a signed-out visitor who
 * opens a shared link (an event, a profile, a notification) is sent back to it
 * after signing in. Only page requests pass through here; any value a client
 * sends in this header itself is replaced. The login page still checks that
 * `next` is a local path before using it.
 */
const PATH_HEADER = "x-together-path";

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(PATH_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: not the API, Next's own files, or files with an extension (icons, images, the service worker).
  matcher: ["/((?!api/|_next/|.*\\.\\w+$).*)"],
};
