import { z } from "zod";
import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { asSystem } from "@/server/db";
import { deleteStored } from "@/server/storage";
import { checkText } from "@/server/moderation";
import { notFound, forbidden } from "@/server/errors";
import { isStaff } from "@/server/auth";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  if (!z.uuid().safeParse(params.id).success) throw notFound("Post not found.");
  const post = await db((tx) => getPost(tx, viewerOf(user), params.id));
  if (!post) throw notFound("This post doesn't exist or isn't visible to you.");
  return { post };
});

const patchSchema = z.object({
  status: z.enum(["active", "closed"]).optional(),
  title: z.string().trim().min(3).max(120).optional(),
  body: z.string().trim().max(3000).optional(),
  visibility: z.enum(["everyone", "friends", "only_me"]).optional(),
});

export const PATCH = handler({ auth: "member", body: patchSchema }, async ({ params, user, db, body }) => {
  if (body.title || body.body) {
    await checkText(`${body.title ?? ""}\n${body.body ?? ""}`, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id });
  }
  await db(async (tx) => {
    const [p] = await tx`select author_id, status from public.posts where id = ${params.id}`;
    if (!p) throw notFound();
    if (p.author_id !== user.id) throw forbidden("Only the author can edit this post.");
    if (p.status === "removed") throw forbidden("This post was removed by moderators.");
    const set = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    if (Object.keys(set).length) await tx`update public.posts set ${tx(set as Record<string, never>)} where id = ${params.id}`;
  });
  return { ok: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  const keys = await db(async (tx) => {
    const [p] = await tx`select author_id from public.posts where id = ${params.id}`;
    if (!p) throw notFound();
    if (p.author_id !== user.id && !isStaff(user)) throw forbidden("Only the author can delete this post.");
    const media = await tx<{ id: string; storage_key: string }[]>`
      select m.id, m.storage_key from public.post_media pm join public.media m on m.id = pm.media_id where pm.post_id = ${params.id}`;
    await tx`delete from public.posts where id = ${params.id}`;
    return media;
  });
  if (keys.length) {
    await asSystem((tx) => tx`delete from public.media where id = any(${keys.map((k) => k.id)}::uuid[])`);
    await deleteStored(keys.map((k) => k.storage_key));
  }
  return { ok: true };
});
