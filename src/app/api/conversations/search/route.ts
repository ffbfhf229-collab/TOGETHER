import { handler } from "@/server/api";

/**
 * Searches the text of messages in the member's own chats (direct, group and
 * Planet intro chats). Row-level security limits results to conversations the
 * member can read; blocked senders are left out.
 */
export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return { items: [] };
  // Escape LIKE wildcards and the escape character itself.
  const pattern = "%" + q.replace(/[\\%_]/g, (ch) => "\\" + ch) + "%";
  const rows = await db((tx) => tx<{
    conversation_id: string; message_id: string; body: string; created_at: Date; kind: string; title: string | null;
    sender: string | null; other: string | null;
  }[]>`
    select msg.conversation_id, msg.id as message_id, msg.body, msg.created_at, c.kind, c.title,
           sp.nickname as sender,
           (select p.nickname from public.conversation_members o join public.profiles p on p.user_id = o.user_id
             where o.conversation_id = c.id and o.user_id <> ${user.id} limit 1) as other
      from public.messages msg
      join public.conversations c on c.id = msg.conversation_id and c.kind in ('direct', 'group', 'intro')
      join public.conversation_members cm on cm.conversation_id = c.id and cm.user_id = ${user.id} and not cm.hidden
      left join public.profiles sp on sp.user_id = msg.sender_id
     where msg.status = 'visible' and msg.kind = 'text'
       and msg.body ilike ${pattern}
       and (msg.sender_id is null or not exists (select 1 from public.blocks b where b.blocker_id = ${user.id} and b.blocked_id = msg.sender_id))
     order by msg.created_at desc
     limit 30`);
  const lower = q.toLowerCase();
  return {
    items: rows.map((r) => {
      const i = r.body.toLowerCase().indexOf(lower);
      const from = Math.max(0, i - 40);
      const snippet = (from > 0 ? "…" : "") + r.body.slice(from, from + 140) + (r.body.length > from + 140 ? "…" : "");
      return {
        conversationId: r.conversation_id,
        messageId: r.message_id,
        title: r.kind === "group" ? (r.title ?? "Group") : (r.other ?? "Chat"),
        snippet,
        senderNickname: r.sender,
        createdAt: r.created_at.toISOString(),
      };
    }),
  };
});
