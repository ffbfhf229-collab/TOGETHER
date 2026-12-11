import { z } from "zod";
import { handler } from "@/server/api";
import { notify } from "@/server/notify";
import { publish } from "@/server/realtime";
import { notFound, forbidden, badRequest } from "@/server/errors";

const schema = z.object({ action: z.enum(["accept", "decline", "withdraw"]) });

/**
 * Accepting an applicant adds them to the post's team chat (created on the
 * first acceptance) and allows direct messages between the two. "withdraw"
 * takes back a waiting application or leaves an activity after acceptance.
 */
export const PATCH = handler({ auth: "member", body: schema }, async ({ params, user, db, body }) => {
  return db(async (tx) => {
    const [a] = await tx<{ id: string; status: string; applicant_id: string; post_id: string; author_id: string; title: string | null; conversation_id: string | null; spots: number | null; accepted_count: number }[]>`
      select a.id, a.status, a.applicant_id, a.post_id, p.author_id, p.title, p.conversation_id, p.spots, p.accepted_count
        from public.post_applications a join public.posts p on p.id = a.post_id where a.id = ${params.id}`;
    if (!a) throw notFound();
    if (body.action === "withdraw") {
      if (a.applicant_id !== user.id) throw forbidden();
      if (a.status === "pending") {
        await tx`update public.post_applications set status = 'withdrawn', decided_at = now() where id = ${a.id}`;
        return { status: "withdrawn" };
      }
      if (a.status !== "accepted") throw badRequest("There's nothing to withdraw.");
      // Leaving: the spot opens again (trigger), the member leaves the team chat, the host is told.
      await tx`update public.post_applications set status = 'withdrawn', decided_at = now() where id = ${a.id}`;
      if (a.conversation_id) {
        await tx`insert into public.messages (conversation_id, sender_id, kind, body)
                 select ${a.conversation_id}, ${user.id}, 'system', ${`${user.nickname} left the team`}
                  where exists (select 1 from public.conversation_members where conversation_id = ${a.conversation_id} and user_id = ${user.id})`;
        await tx`delete from public.conversation_members where conversation_id = ${a.conversation_id} and user_id = ${user.id}`;
        await publish(tx, { topic: `conv:${a.conversation_id}`, type: "message", data: { conversationId: a.conversation_id } });
      }
      await notify(tx, { userId: a.author_id, type: "participant_left", actorId: user.id, entityType: "post", entityId: a.post_id, data: { title: a.title } });
      return { status: "withdrawn", left: true };
    }
    if (a.author_id !== user.id) throw forbidden("Only the author can decide.");
    if (a.status !== "pending") throw badRequest("This application was already handled.");
    if (body.action === "decline") {
      await tx`update public.post_applications set status = 'declined', decided_at = now() where id = ${a.id}`;
      await notify(tx, { userId: a.applicant_id, type: "application_declined", actorId: user.id, entityType: "post", entityId: a.post_id, data: { title: a.title } });
      return { status: "declined" };
    }
    if (a.spots !== null && a.accepted_count >= a.spots) throw badRequest("All spots are already filled. Increase the spots or close the post.");
    await tx`update public.post_applications set status = 'accepted', decided_at = now() where id = ${a.id}`;
    let conversationId = a.conversation_id;
    if (!conversationId) {
      const [c] = await tx<{ id: string }[]>`
        insert into public.conversations (kind, title, created_by, post_id)
        values ('group', ${(a.title ?? "Team chat").slice(0, 80)}, ${user.id}, ${a.post_id}) returning id`;
      conversationId = c.id;
      await tx`insert into public.conversation_members (conversation_id, user_id, role) values (${c.id}, ${user.id}, 'owner')`;
      await tx`update public.posts set conversation_id = ${c.id} where id = ${a.post_id}`;
    }
    await tx`insert into public.conversation_members (conversation_id, user_id, role) values (${conversationId}, ${a.applicant_id}, 'member') on conflict do nothing`;
    const [nick] = await tx`select nickname from public.profiles where user_id = ${a.applicant_id}`;
    await tx`insert into public.messages (conversation_id, sender_id, kind, body) values (${conversationId}, ${user.id}, 'system', ${`${nick?.nickname ?? "A new member"} joined the team`})`;
    await publish(tx, { topic: `conv:${conversationId}`, type: "message", data: { conversationId } });
    await notify(tx, { userId: a.applicant_id, type: "application_accepted", actorId: user.id, entityType: "conversation", entityId: conversationId, data: { title: a.title, postId: a.post_id } });
    return { status: "accepted", conversationId };
  });
});
