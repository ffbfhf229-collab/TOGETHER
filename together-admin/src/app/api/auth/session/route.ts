import { ownerRoute } from "@/server/http";
import { sessionInfo } from "@/server/auth/login";
import { csrfToken } from "@/server/auth/session";

/** The current session (owner name, expiry, warnings) and a fresh CSRF token. */
export const GET = ownerRoute({}, async ({ session }) => ({ ...(await sessionInfo(session)), csrf: csrfToken(session.id) }));
