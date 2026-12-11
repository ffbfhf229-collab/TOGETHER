import { z } from "zod";
import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";
import type { Interest } from "@/lib/types";

/**
 * What the member asked "For you" to leave out: hidden topics and creators
 * they see less of. Listed in Settings so every choice can be undone.
 */
export const GET = handler({ auth: "member" }, async ({ user, db }) =>
  db(async (tx) => {
    const hiddenTopics = await tx<Interest[]>`
      select i.id, i.name, i.icon, i.color from public.feed_feedback f join public.interests i on i.id = f.category_id
       where f.user_id = ${user.id} and f.kind = 'hide_category' order by i.sort_order, i.name`;
    const creators = await tx<{ id: string; nickname: string; avatar_id: string | null }[]>`
      select pr.user_id as id, pr.nickname, pr.avatar_id from public.feed_feedback f join public.profiles pr on pr.user_id = f.author_id
       where f.user_id = ${user.id} and f.kind = 'less_from_author' order by f.created_at desc`;
    return { hiddenTopics, lessFrom: creators.map((c) => ({ id: c.id, nickname: c.nickname, avatarUrl: mediaUrl(c.avatar_id) })) };
  }),
);

const undoSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hide_category"), categoryId: z.string().regex(/^[a-z0-9_-]{1,40}$/) }),
  z.object({ kind: z.literal("less_from_author"), authorId: z.uuid() }),
]);

/** Undo one choice. */
export const DELETE = handler({ auth: "member", body: undoSchema }, async ({ user, db, body }) => {
  await db((tx) =>
    body.kind === "hide_category"
      ? tx`delete from public.feed_feedback where user_id = ${user.id} and kind = 'hide_category' and category_id = ${body.categoryId}`
      : tx`delete from public.feed_feedback where user_id = ${user.id} and kind = 'less_from_author' and author_id = ${body.authorId}`,
  );
  return { ok: true };
});
