import { z } from "zod";
import { handler } from "@/server/api";
import { currentCall, startCall } from "@/server/calls";

/** The member's ringing or active call, if any. */
export const GET = handler({ auth: "member" }, async ({ user, db }) => ({ call: await db((tx) => currentCall(tx, user)) }));

const body = z.object({ conversationId: z.uuid(), kind: z.enum(["audio", "video"]) });

export const POST = handler({ auth: "member", body, limit: "call" }, async ({ user, db, body }) => ({
  call: await db((tx) => startCall(tx, user, body.conversationId, body.kind)),
}));
