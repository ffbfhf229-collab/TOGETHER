import { handler } from "@/server/api";
import { toMe } from "@/server/me";

export const GET = handler({ auth: "none" }, async ({ user }) => ({ user: user ? toMe(user) : null }));
