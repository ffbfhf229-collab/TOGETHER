import { z } from "zod";
import { handler } from "@/server/api";
import { relaySignal, takeSignal } from "@/server/calls";

const schema = z.object({
  payload: z.object({
    type: z.enum(["offer", "answer", "candidate", "renegotiate"]),
    sdp: z.string().max(20000).optional(),
    candidate: z.record(z.string(), z.unknown()).optional(),
  }),
});

/** WebRTC signalling for one-to-one calls. */
export const POST = handler({ auth: "member", body: schema, limit: "voiceSignal" }, async ({ user, db, params, body }) => {
  await db((tx) => relaySignal(tx, user, params.id, body.payload));
  return { ok: true };
});

/** Fetches a large signalling message that was parked in the database. */
export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const id = Number(query.get("id"));
  if (!Number.isInteger(id)) return { payload: null };
  return { payload: await db((tx) => takeSignal(tx, user, id)) };
});
