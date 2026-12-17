import { handler } from "@/server/api";
import { startVerification, verificationState } from "@/server/verification";

/** Your participant verification status, and whether a provider is connected at all. */
export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  return { verification: await db((tx) => verificationState(tx, user.id)) };
});

/** Starts verification with the configured provider; 503 when none is configured (never simulated). */
export const POST = handler({ auth: "member", limit: "verification" }, async ({ user }) => {
  return startVerification(user);
});
