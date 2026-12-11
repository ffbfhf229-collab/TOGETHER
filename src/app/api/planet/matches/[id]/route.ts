import { z } from "zod";
import { handler } from "@/server/api";
import { decideMatch, getMatch } from "@/server/planet";

export const GET = handler({ auth: "member" }, async ({ user, params }) => ({ match: await getMatch(user, params.id) }));

const body = z.object({ decision: z.enum(["accept", "decline"]) });

export const PATCH = handler({ auth: "member", body }, async ({ user, params, body }) => decideMatch(user, params.id, body.decision));
