import { z } from "zod";
import { handler } from "@/server/api";
import { publish } from "@/server/realtime";
import { forbidden } from "@/server/errors";

const schema = z.object({
  to: z.uuid(),
  payload: z.object({
    type: z.enum(["offer", "answer", "candidate"]),
    sdp: z.string().max(20000).optional(),
    candidate: z.record(z.string(), z.unknown()).optional(),
  }),
});

/**
 * WebRTC signalling for voice rooms (peer-to-peer audio). Small messages go
 * straight through NOTIFY; large SDP bodies are parked in voice_signals.
 */
export const POST = handler({ auth: "member", body: schema, limit: "voiceSignal" }, async ({ params, user, db, body }) => {
  await db(async (tx) => {
    const [both] = await tx`
      select count(*)::int as n from public.voice_participants
       where channel_id = ${params.channelId} and user_id in (${user.id}, ${body.to}) and last_seen_at > now() - interval '40 seconds'`;
    if (both.n < 2) throw forbidden("Both people need to be in the voice room.");
    const payload = JSON.stringify(body.payload);
    if (payload.length < 6000) {
      await publish(tx, { to: [body.to], type: "voice_signal", data: { from: user.id, channelId: params.channelId, payload: body.payload } });
    } else {
      const [row] = await tx<{ id: string }[]>`
        insert into public.voice_signals (channel_id, from_user, to_user, payload) values (${params.channelId}, ${user.id}, ${body.to}, ${tx.json(body.payload as never)}) returning id`;
      await publish(tx, { to: [body.to], type: "voice_signal", data: { from: user.id, channelId: params.channelId, signalId: String(row.id) } });
    }
  });
  return { ok: true };
});

export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const id = Number(query.get("id"));
  if (!Number.isInteger(id)) return { payload: null };
  const [row] = await db((tx) => tx`delete from public.voice_signals where id = ${id} and to_user = ${user.id} returning payload`);
  return { payload: row?.payload ?? null };
});
