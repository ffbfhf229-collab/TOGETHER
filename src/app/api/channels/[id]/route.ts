import { z } from "zod";
import { handler } from "@/server/api";
import { notFound, forbidden, badRequest } from "@/server/errors";

const patch = z.object({ topic: z.string().trim().max(200).optional(), name: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,31}$/).optional() });

export const PATCH = handler({ auth: "member", body: patch }, async ({ params, db, body }) => {
  await db(async (tx) => {
    const [ch] = await tx`select community_id, app.community_role(community_id) as role from public.community_channels where id = ${params.id}`;
    if (!ch) throw notFound();
    if (!["owner", "moderator"].includes(ch.role)) throw forbidden();
    const set = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    if (Object.keys(set).length) await tx`update public.community_channels set ${tx(set as Record<string, never>)} where id = ${params.id}`;
  });
  return { ok: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, db }) => {
  await db(async (tx) => {
    const [ch] = await tx`select community_id, app.community_role(community_id) as role from public.community_channels where id = ${params.id}`;
    if (!ch) throw notFound();
    if (!["owner", "moderator"].includes(ch.role)) throw forbidden();
    const [{ n }] = await tx`select count(*)::int as n from public.community_channels where community_id = ${ch.community_id} and kind <> 'voice'`;
    const [self] = await tx`select kind from public.community_channels where id = ${params.id}`;
    if (self.kind !== "voice" && n <= 1) throw badRequest("A community needs at least one text channel.");
    await tx`delete from public.community_channels where id = ${params.id}`;
  });
  return { ok: true };
});
