import { z } from "zod";
import { handler } from "@/server/api";
import { pairInfo, friendRequestBlocker, assertCan } from "@/server/safety";
import { notify } from "@/server/notify";
import { mediaUrl } from "@/server/storage";
import { notFound } from "@/server/errors";
import type { Plan } from "@/lib/constants";
import { makeFriends } from "@/server/friends";

type Row = { id: string; created_at: Date; source: string; user_id: string; nickname: string; avatar_id: string | null; plan: Plan; bio: string };

export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  return db(async (tx) => {
    const incoming = await tx<Row[]>`
      select r.id, r.created_at, r.source, pr.user_id, pr.nickname, pr.avatar_id, m.plan, pr.bio
        from public.friend_requests r join public.profiles pr on pr.user_id = r.from_user join public.members m on m.id = r.from_user
       where r.to_user = ${user.id} and r.status = 'pending' and m.status = 'active' order by r.created_at desc`;
    const outgoing = await tx<Row[]>`
      select r.id, r.created_at, r.source, pr.user_id, pr.nickname, pr.avatar_id, m.plan, pr.bio
        from public.friend_requests r join public.profiles pr on pr.user_id = r.to_user join public.members m on m.id = r.to_user
       where r.from_user = ${user.id} and r.status = 'pending' order by r.created_at desc`;
    const map = (r: Row) => ({
      id: r.id,
      createdAt: r.created_at.toISOString(),
      source: r.source,
      user: { id: r.user_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan },
      bio: r.bio,
    });
    return { incoming: incoming.map(map), outgoing: outgoing.map(map) };
  });
});

const schema = z.object({ targetId: z.uuid(), source: z.enum(["search", "profile", "post", "community", "club"]).default("profile") });

export const POST = handler({ auth: "member", body: schema, limit: "friendRequest" }, async ({ body, user, db }) => {
  return db(async (tx) => {
    // One request at a time per pair: two people asking each other at the same moment become friends instead of
    // leaving two opposite pending requests (neither would see the other's uncommitted request).
    await tx`select pg_advisory_xact_lock(hashtextextended(${`friend-pair:${[user.id, body.targetId].sort().join(":")}`}, 0))`;
    const pair = await pairInfo(tx, user, body.targetId);
    if (!pair) throw notFound("Member not found.");
    if (body.source === "search") {
      await tx`insert into public.friend_search_actions (user_id, target_id, action) values (${user.id}, ${body.targetId}, 'request')
               on conflict (user_id, target_id) do update set action = 'request', created_at = now()`;
    }
    assertCan(friendRequestBlocker(user, body.targetId, pair));
    // They already asked us: accepting is mutual consent.
    if (pair.request?.direction === "incoming") {
      await tx`update public.friend_requests set status = 'accepted', responded_at = now() where id = ${pair.request.id}`;
      await makeFriends(tx, user.id, body.targetId);
      await notify(tx, { userId: body.targetId, type: "friend_accepted", actorId: user.id, entityType: "user", entityId: user.id });
      return { status: "friends" };
    }
    const [r] = await tx<{ id: string }[]>`
      insert into public.friend_requests (from_user, to_user, source) values (${user.id}, ${body.targetId}, ${body.source}) returning id`;
    await notify(tx, { userId: body.targetId, type: "friend_request", actorId: user.id, entityType: "friend_request", entityId: r.id });
    return { status: "requested", id: r.id };
  });
});
