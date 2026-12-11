import { z } from "zod";
import { handler } from "@/server/api";
import { getCall, updateCall } from "@/server/calls";

export const GET = handler({ auth: "member" }, async ({ user, db, params }) => ({ call: await db((tx) => getCall(tx, user, params.id)) }));

const body = z.object({ action: z.enum(["accept", "decline", "cancel", "end", "fail"]) });

export const PATCH = handler({ auth: "member", body }, async ({ user, db, params, body }) => ({
  call: await db((tx) => updateCall(tx, user, params.id, body.action)),
}));
