import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { creatorDashboard } from "@/server/dashboard";

// The signed-in member's creator dashboard (src/server/dashboard.ts scopes every number to them).
export const GET = handler({ auth: "member" }, async ({ user }) => asSystem((tx) => creatorDashboard(tx, user.id), user.id));
