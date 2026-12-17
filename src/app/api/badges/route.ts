import { handler } from "@/server/api";

export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  if (!user.onboarded) return { notifications: 0, messages: 0, friendRequests: 0, coins: 0 };
  const [row] = await db((tx) => tx<{ notifications: number; messages: number; friend_requests: number; coins: number }[]>`
    select
      (select count(*)::int from public.notifications where user_id = ${user.id} and read_at is null) as notifications,
      (select count(*)::int from public.conversation_members cm
         join public.conversations c on c.id = cm.conversation_id and c.kind in ('direct', 'group')
         join public.messages msg on msg.conversation_id = cm.conversation_id
        where cm.user_id = ${user.id} and not cm.muted and not cm.hidden
          and msg.created_at > cm.last_read_at and msg.sender_id is distinct from ${user.id} and msg.status = 'visible') as messages,
      (select count(*)::int from public.friend_requests where to_user = ${user.id} and status = 'pending') as friend_requests,
      coalesce((select balance from public.coin_wallets where user_id = ${user.id}), 0) as coins`);
  return { notifications: row.notifications, messages: row.messages, friendRequests: row.friend_requests, coins: row.coins };
});
