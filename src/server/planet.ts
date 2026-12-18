import "server-only";
import type { Tx } from "./db";
import { asSystem } from "./db";
import type { SessionUser } from "./auth";
import { publish } from "./realtime";
import { notify, audit } from "./notify";
import { makeFriends } from "./friends";
import { mediaUrl } from "./storage";
import { badRequest, forbidden, notFound } from "./errors";
import type { PlanetFiltersInput } from "@/lib/validation";
import type { Interest, MatchReason, PlanetFilters, PlanetMatch, PlanetState } from "@/lib/types";
import type { Availability, Goal, Plan } from "@/lib/constants";

/**
 * Planet: real-time friend matching between members who are searching at the
 * same moment.
 *
 * Safety rules (enforced here, on the server):
 *   • adults are only matched with adults, members under 18 only with members
 *     under 18; members waiting for guardian consent can't search
 *   • both members' filters must accept each other (age, gender, languages,
 *     country, interests)
 *   • blocked pairs, existing friends, pending requests and anyone matched in
 *     the last 30 days are never matched
 *   • only members who accept friend requests from everyone and aren't
 *     invisible take part; no location beyond the country is ever shared
 *   • a search runs for at most 10 minutes and only while the searcher's app
 *     is open (heartbeat); at most 15 matches per day
 *
 * Among everyone who passes those rules, the most compatible person is picked.
 * Compatibility (0–100) only uses what both profiles really say:
 *   shared interests 15 each (max 45) · a common language 20 · free at the same
 *   times 15 (7 if either hasn't said) · same country 10 · close in age up to 10.
 *
 * Matching runs as the system role under a transaction-scoped advisory lock,
 * so two searchers are never paired twice at the same time.
 */
export const SEARCH_MINUTES = 10;
const ACTIVE_SECONDS = 25;
const DAILY_MATCHES = 15;
const REMATCH_DAYS = 30;
const LOCK_KEY = 0x504c414e; // "PLAN"

export function normalizeFilters(user: SessionUser, f: PlanetFiltersInput): PlanetFilters {
  const min = user.isMinor ? 13 : 18;
  const max = user.isMinor ? 17 : 99;
  const ageMin = Math.min(max, Math.max(min, f.ageMin ?? min));
  const ageMax = Math.max(ageMin, Math.min(max, f.ageMax ?? max));
  return {
    ageMin,
    ageMax,
    gender: f.gender ?? "any",
    languages: f.languages ?? [],
    interests: f.interests ?? [],
    countryCode: f.countryCode ?? null,
    availability: f.availability ?? [],
    goals: f.goals ?? [],
  };
}

type QueueRow = { user_id: string; filters: PlanetFilters; status: PlanetState["status"]; match_id: string | null; started_at: Date; expires_at: Date };

/** Reasons a member can't use Planet right now (null = they can). */
async function planetBlocker(tx: Tx, user: SessionUser): Promise<string | null> {
  if (user.needsGuardian) return "Your parent or guardian needs to confirm your account first.";
  if (user.status !== "active") return "Planet isn't available while your account is restricted.";
  const [p] = await tx<{ invisible: boolean; requests_from: string; onboarded: boolean }[]>`
    select coalesce(ps.invisible, false) as invisible, coalesce(ps.friend_requests_from, 'everyone') as requests_from,
           pr.onboarding_completed_at is not null as onboarded
      from public.profiles pr left join public.user_privacy_settings ps on ps.user_id = pr.user_id
     where pr.user_id = ${user.id}`;
  if (!p?.onboarded) return "Finish setting up your profile first.";
  if (p.invisible) return "You're invisible in Find Friends. Turn that off in Settings → Privacy to use Planet.";
  if (p.requests_from !== "everyone") return "Planet introduces you to new people. Allow friend requests from everyone in Settings → Privacy to use it.";
  return null;
}

export async function startSearch(user: SessionUser, input: PlanetFiltersInput): Promise<PlanetState> {
  const filters = normalizeFilters(user, input);
  await asSystem(async (tx) => {
    const blocker = await planetBlocker(tx, user);
    if (blocker) throw forbidden(blocker);
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from public.friend_matches
       where ${user.id}::uuid in (user_a, user_b) and created_at > now() - interval '24 hours'`;
    if (n >= DAILY_MATCHES) throw badRequest(`You've met ${DAILY_MATCHES} people on Planet today. Come back tomorrow for more.`);
    const [waiting] = await tx<{ id: string }[]>`
      select id from public.friend_matches
       where status = 'open' and expires_at > now()
         and ((user_a = ${user.id} and a_decision = 'pending') or (user_b = ${user.id} and b_decision = 'pending'))
       limit 1`;
    if (waiting) throw badRequest("Answer your current match first: accept or decline.");
    await tx`
      insert into public.friend_match_queue (user_id, filters, status, match_id, started_at, expires_at, last_seen_at)
      values (${user.id}, ${tx.json(filters as never)}, 'searching', null, now(), now() + make_interval(mins => ${SEARCH_MINUTES}), now())
      on conflict (user_id) do update set
        filters = excluded.filters, status = 'searching', match_id = null,
        started_at = now(), expires_at = excluded.expires_at, last_seen_at = now()`;
    await audit(tx, user.id, "planet.search_started", undefined, {});
  }, user.id);
  return pollSearch(user);
}

export async function stopSearch(user: SessionUser) {
  await asSystem((tx) => tx`update public.friend_match_queue set status = 'stopped' where user_id = ${user.id} and status = 'searching'`, user.id);
}

/** Heartbeat + matching. Called every few seconds by a searching member's app. */
export async function pollSearch(user: SessionUser): Promise<PlanetState> {
  return asSystem(async (tx) => {
    // Lock order: the matching lock first, then queue rows. Taking my own row first and the
    // lock second deadlocks against a matcher that holds the lock and needs my row.
    const [peek] = await tx<{ searching: boolean }[]>`
      select status = 'searching' and expires_at > now() as searching from public.friend_match_queue where user_id = ${user.id}`;
    if (peek?.searching) await tx`select pg_advisory_xact_lock(${LOCK_KEY}::bigint)`;
    let [q] = await tx<QueueRow[]>`
      update public.friend_match_queue set last_seen_at = now() where user_id = ${user.id}
      returning user_id, filters, status, match_id, started_at, expires_at`;
    if (q?.status === "searching") {
      if (q.expires_at.getTime() <= Date.now()) {
        [q] = await tx<QueueRow[]>`
          update public.friend_match_queue set status = 'expired' where user_id = ${user.id}
          returning user_id, filters, status, match_id, started_at, expires_at`;
      } else if (peek?.searching) {
        // (A search that started after the peek is matched on the next heartbeat, never out of lock order.)
        const matchId = await tryMatch(tx, user);
        if (matchId) q = { ...q, status: "matched", match_id: matchId };
      }
    }
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from public.friend_match_queue q join public.members m on m.id = q.user_id
       where q.status = 'searching' and q.expires_at > now() and q.last_seen_at > now() - make_interval(secs => ${ACTIVE_SECONDS})
         and q.user_id <> ${user.id} and m.is_minor = ${user.isMinor}`;
    const match = q?.match_id ? await loadMatch(tx, user, q.match_id) : null;
    return {
      status: q?.status ?? "idle",
      filters: q?.filters ?? null,
      startedAt: q?.started_at.toISOString() ?? null,
      expiresAt: q?.expires_at.toISOString() ?? null,
      searchingNow: n,
      match,
    };
  }, user.id);
}

async function tryMatch(tx: Tx, user: SessionUser): Promise<string | null> {
  const [c] = await tx<{ id: string; shared: string[]; compatibility: number; reasons: MatchReason[] }[]>`
    with me as (
      select q.user_id, q.filters, m.is_minor, m.age, pr.gender, pr.languages, pr.country_code, pr.availability, pr.goals,
             coalesce(array(select ui.interest_id from public.user_interests ui where ui.user_id = q.user_id), '{}') as interests
        from public.friend_match_queue q
        join public.members m on m.id = q.user_id
        join public.profiles pr on pr.user_id = q.user_id
       where q.user_id = ${user.id} and q.status = 'searching'
    ),
    cand as (
      select q.user_id, q.filters, q.started_at, m.age, pr.gender, pr.languages, pr.country_code, pr.availability, pr.goals,
             coalesce(array(select ui.interest_id from public.user_interests ui where ui.user_id = q.user_id), '{}') as interests
        from public.friend_match_queue q
        join public.members m on m.id = q.user_id
        join public.profiles pr on pr.user_id = q.user_id
        left join public.user_privacy_settings ps on ps.user_id = q.user_id
        cross join me
       where q.status = 'searching' and q.expires_at > now()
         and q.last_seen_at > now() - make_interval(secs => ${ACTIVE_SECONDS})
         and q.user_id <> me.user_id
         and m.status = 'active' and not m.needs_guardian
         and m.is_minor = me.is_minor
         and pr.onboarding_completed_at is not null
         and not coalesce(ps.invisible, false)
         and coalesce(ps.friend_requests_from, 'everyone') = 'everyone'
         and not app.is_blocked_between(me.user_id, q.user_id)
         and not exists (select 1 from public.friendships f where f.user_a = least(me.user_id, q.user_id) and f.user_b = greatest(me.user_id, q.user_id))
         and not exists (select 1 from public.friend_requests r where r.status = 'pending'
                          and ((r.from_user = me.user_id and r.to_user = q.user_id) or (r.from_user = q.user_id and r.to_user = me.user_id)))
         and not exists (select 1 from public.friend_matches fm
                          where fm.user_a = least(me.user_id, q.user_id) and fm.user_b = greatest(me.user_id, q.user_id)
                            and fm.created_at > now() - make_interval(days => ${REMATCH_DAYS}))
    ),
    fits as (
      select c.user_id, c.started_at,
             array(select unnest(c.interests) intersect select unnest(me.interests)) as shared,
             (c.languages && me.languages) as lang,
             case when cardinality(c.availability) = 0 or cardinality(me.availability) = 0 then null
                  else c.availability && me.availability end as avail,
             (c.country_code is not null and c.country_code = me.country_code) as same_country,
             abs(c.age - me.age) as age_gap
      from cand c cross join me
     where c.age between (me.filters->>'ageMin')::int and (me.filters->>'ageMax')::int
       and me.age between (c.filters->>'ageMin')::int and (c.filters->>'ageMax')::int
       and (me.filters->>'gender' = 'any' or c.gender = me.filters->>'gender')
       and (c.filters->>'gender' = 'any' or me.gender = c.filters->>'gender')
       and (jsonb_array_length(me.filters->'languages') = 0 or c.languages && array(select jsonb_array_elements_text(me.filters->'languages')))
       and (jsonb_array_length(c.filters->'languages') = 0 or me.languages && array(select jsonb_array_elements_text(c.filters->'languages')))
       and (me.filters->>'countryCode' is null or c.country_code = me.filters->>'countryCode')
       and (c.filters->>'countryCode' is null or me.country_code = c.filters->>'countryCode')
       and (jsonb_array_length(me.filters->'interests') = 0 or c.interests && array(select jsonb_array_elements_text(me.filters->'interests')))
       and (jsonb_array_length(c.filters->'interests') = 0 or me.interests && array(select jsonb_array_elements_text(c.filters->'interests')))
       and (jsonb_array_length(coalesce(me.filters->'availability', '[]'::jsonb)) = 0
            or c.availability && array(select jsonb_array_elements_text(me.filters->'availability')))
       and (jsonb_array_length(coalesce(c.filters->'availability', '[]'::jsonb)) = 0
            or me.availability && array(select jsonb_array_elements_text(c.filters->'availability')))
       and (jsonb_array_length(coalesce(me.filters->'goals', '[]'::jsonb)) = 0
            or c.goals && array(select jsonb_array_elements_text(me.filters->'goals')))
       and (jsonb_array_length(coalesce(c.filters->'goals', '[]'::jsonb)) = 0
            or me.goals && array(select jsonb_array_elements_text(c.filters->'goals')))
    ),
    scored as (
      select f.user_id, f.started_at, f.shared,
             ( least(45, 15 * cardinality(f.shared))
             + case when f.lang then 20 else 0 end
             + case when f.avail then 15 when f.avail is null then 7 else 0 end
             + case when f.same_country then 10 else 0 end
             + greatest(0, 10 - 2 * f.age_gap) )::int as compatibility,
             array_remove(array[
               case when cardinality(f.shared) > 0 then 'interests' end,
               case when f.lang then 'language' end,
               case when f.avail then 'availability' end,
               case when f.same_country then 'country' end,
               case when f.age_gap <= 2 then 'age' end
             ]::text[], null) as reasons
        from fits f
    )
    select s.user_id as id, s.shared, s.compatibility, s.reasons
      from scored s
     order by s.compatibility desc, s.started_at asc
     limit 1`;
  if (!c) return null;

  const [a, b] = [user.id, c.id].sort();
  const names = c.shared.length
    ? (await tx<{ name: string }[]>`select name from public.interests where id = any(${c.shared}::text[]) order by sort_order limit 3`).map((r) => r.name)
    : [];
  const [conv] = await tx<{ id: string }[]>`insert into public.conversations (kind, created_by) values ('intro', null) returning id`;
  await tx`insert into public.conversation_members (conversation_id, user_id, role) values (${conv.id}, ${a}, 'member'), (${conv.id}, ${b}, 'member')`;
  const intro = names.length
    ? `You matched on Planet! You both like ${names.join(", ")}. Say hi — if you both tap Accept, you become friends and this chat stays in Messages.`
    : "You matched on Planet! Say hi — if you both tap Accept, you become friends and this chat stays in Messages.";
  await tx`insert into public.messages (conversation_id, sender_id, kind, body) values (${conv.id}, null, 'system', ${intro})`;
  const [m] = await tx<{ id: string }[]>`
    insert into public.friend_matches (user_a, user_b, conversation_id, shared_interests, compatibility, match_reasons)
    values (${a}, ${b}, ${conv.id}, ${c.shared}::text[], ${c.compatibility}, ${c.reasons}::text[]) returning id`;
  await tx`update public.friend_match_queue set status = 'matched', match_id = ${m.id} where user_id in (${a}, ${b})`;
  await publish(tx, { to: [a, b], type: "planet", data: { matchId: m.id, event: "matched" } });
  await notify(tx, { userId: c.id, type: "friend_match", actorId: user.id, entityType: "friend_match", entityId: m.id });
  await notify(tx, { userId: user.id, type: "friend_match", actorId: c.id, entityType: "friend_match", entityId: m.id });
  return m.id;
}

type MatchRow = {
  id: string; user_a: string; user_b: string; conversation_id: string | null; shared_interests: string[];
  a_decision: PlanetMatch["myDecision"]; b_decision: PlanetMatch["myDecision"]; status: PlanetMatch["status"];
  created_at: Date; expires_at: Date; compatibility: number | null; match_reasons: MatchReason[] | null;
};

async function loadMatch(tx: Tx, user: SessionUser, id: string): Promise<PlanetMatch | null> {
  const [m] = await tx<MatchRow[]>`select * from public.friend_matches where id = ${id} and ${user.id}::uuid in (user_a, user_b)`;
  if (!m) return null;
  const otherId = m.user_a === user.id ? m.user_b : m.user_a;
  const [o] = await tx<{
    id: string; nickname: string; display_name: string | null; avatar_id: string | null; age: number; show_age: boolean;
    country_code: string | null; bio: string; languages: string[]; availability: Availability[]; goals: Goal[]; plan: Plan; interests: Interest[];
  }[]>`
    select pr.user_id as id, pr.nickname, pr.display_name, pr.avatar_id, m.age, coalesce(ps.show_age, true) as show_age,
           pr.country_code, pr.bio, pr.languages, pr.availability, pr.goals, m.plan,
           coalesce((select json_agg(json_build_object('id', i.id, 'name', i.name, 'icon', i.icon, 'color', i.color) order by i.sort_order)
                       from public.user_interests ui join public.interests i on i.id = ui.interest_id where ui.user_id = pr.user_id), '[]'::json) as interests
      from public.profiles pr join public.members m on m.id = pr.user_id
      left join public.user_privacy_settings ps on ps.user_id = pr.user_id
     where pr.user_id = ${otherId}`;
  if (!o) return null;
  const mine = m.user_a === user.id ? m.a_decision : m.b_decision;
  const theirs = m.user_a === user.id ? m.b_decision : m.a_decision;
  return {
    id: m.id,
    status: m.status,
    myDecision: mine,
    theirDecision: theirs,
    conversationId: m.conversation_id,
    createdAt: m.created_at.toISOString(),
    expiresAt: m.expires_at.toISOString(),
    sharedInterests: o.interests.filter((i) => m.shared_interests.includes(i.id)),
    compatibility: m.compatibility,
    matchReasons: m.match_reasons ?? [],
    other: {
      id: o.id,
      nickname: o.nickname,
      displayName: o.display_name,
      avatarUrl: mediaUrl(o.avatar_id),
      age: o.show_age ? o.age : null,
      countryCode: o.country_code,
      bio: o.bio,
      languages: o.languages,
      interests: o.interests,
      availability: o.availability,
      goals: o.goals ?? [],
      plan: o.plan,
    },
  };
}

export async function getMatch(user: SessionUser, id: string) {
  const m = await asSystem((tx) => loadMatch(tx, user, id), user.id);
  if (!m) throw notFound("Match not found.");
  return m;
}

/**
 * Accept or decline a match. Both accept → friends, and the intro chat becomes
 * a normal direct chat. A decline (or a block) closes the intro chat.
 */
export async function decideMatch(user: SessionUser, id: string, decision: "accept" | "decline"): Promise<{ match: PlanetMatch; conversationId: string | null }> {
  return asSystem(async (tx) => {
    const [m] = await tx<MatchRow[]>`select * from public.friend_matches where id = ${id} for update`;
    if (!m || (m.user_a !== user.id && m.user_b !== user.id)) throw notFound("Match not found.");
    const isA = m.user_a === user.id;
    const otherId = isA ? m.user_b : m.user_a;
    let conversationId = m.conversation_id;
    if (m.status !== "open") throw badRequest(m.status === "friends" ? "You're already friends." : "This match has ended.");
    if (m.expires_at.getTime() <= Date.now()) {
      await closeMatch(tx, m, "expired");
      throw badRequest("This match has expired.");
    }
    const [{ nickname }] = await tx<{ nickname: string }[]>`select nickname from public.profiles where user_id = ${user.id}`;

    if (decision === "decline") {
      if (isA) await tx`update public.friend_matches set a_decision = 'declined' where id = ${id}`;
      else await tx`update public.friend_matches set b_decision = 'declined' where id = ${id}`;
      await closeMatch(tx, m, "declined");
      await tx`update public.friend_match_queue set status = 'stopped' where user_id = ${user.id} and match_id = ${id}`;
      await publish(tx, { to: [otherId], type: "planet", data: { matchId: id, event: "declined" } });
    } else {
      const theirs = isA ? m.b_decision : m.a_decision;
      if (isA) await tx`update public.friend_matches set a_decision = 'accepted' where id = ${id}`;
      else await tx`update public.friend_matches set b_decision = 'accepted' where id = ${id}`;
      if (theirs === "accepted") {
        const [pair] = await tx<{ blocked: boolean; cross_age: boolean }[]>`
          select app.is_blocked_between(${user.id}, ${otherId}) as blocked,
                 (select is_minor from public.members where id = ${user.id}) <> (select is_minor from public.members where id = ${otherId}) as cross_age`;
        if (pair?.blocked || pair?.cross_age) {
          await closeMatch(tx, m, "declined");
          throw forbidden("You can't connect with this member.");
        }
        await makeFriends(tx, user.id, otherId);
        await tx`delete from public.friend_requests where status = 'pending'
                  and ((from_user = ${user.id} and to_user = ${otherId}) or (from_user = ${otherId} and to_user = ${user.id}))`;
        const key = [user.id, otherId].sort().join(":");
        const [direct] = await tx<{ id: string }[]>`select id from public.conversations where direct_key = ${key}`;
        if (m.conversation_id) {
          if (direct) {
            await tx`update public.conversations set closed_at = now() where id = ${m.conversation_id}`;
            await tx`insert into public.messages (conversation_id, sender_id, kind, body)
                     values (${m.conversation_id}, null, 'system', 'You are now friends! Keep chatting in your direct conversation.')`;
            await tx`update public.conversation_members set hidden = false where conversation_id = ${direct.id}`;
            conversationId = direct.id;
          } else {
            await tx`update public.conversations set kind = 'direct', direct_key = ${key} where id = ${m.conversation_id}`;
            await tx`insert into public.messages (conversation_id, sender_id, kind, body)
                     values (${m.conversation_id}, null, 'system', 'You are now friends! This chat stays in Messages.')`;
          }
          await publish(tx, { topic: `conv:${m.conversation_id}`, type: "message", data: { conversationId: m.conversation_id } });
        }
        await tx`update public.friend_matches set status = 'friends', decided_at = now() where id = ${id}`;
        await publish(tx, { to: [user.id, otherId], type: "planet", data: { matchId: id, event: "friends" } });
        await publish(tx, { to: [user.id, otherId], type: "inbox", data: {} });
        await notify(tx, { userId: otherId, type: "friend_accepted", actorId: user.id, entityType: "user", entityId: user.id });
        await audit(tx, user.id, "planet.friends", { type: "user", id: otherId });
      } else {
        await publish(tx, { to: [otherId], type: "planet", data: { matchId: id, event: "accepted", by: nickname } });
      }
    }
    const match = await loadMatch(tx, user, id);
    return { match: match!, conversationId };
  }, user.id);
}

async function closeMatch(tx: Tx, m: MatchRow, status: "declined" | "expired") {
  await tx`update public.friend_matches set status = ${status}, decided_at = now() where id = ${m.id}`;
  if (m.conversation_id) {
    await tx`update public.conversations set closed_at = now() where id = ${m.conversation_id} and kind = 'intro'`;
    await tx`insert into public.messages (conversation_id, sender_id, kind, body)
             values (${m.conversation_id}, null, 'system', ${status === "expired" ? "This intro chat expired." : "This intro chat has ended."})`;
    await publish(tx, { topic: `conv:${m.conversation_id}`, type: "message", data: { conversationId: m.conversation_id } });
  }
  await publish(tx, { to: [m.user_a, m.user_b], type: "inbox", data: {} });
}

/** Ends a member's open matches with someone they block or report. */
export async function endMatchesBetween(tx: Tx, a: string, b: string) {
  const rows = await tx<MatchRow[]>`
    select * from public.friend_matches
     where status = 'open' and user_a = least(${a}::uuid, ${b}::uuid) and user_b = greatest(${a}::uuid, ${b}::uuid)`;
  for (const m of rows) await closeMatch(tx, m, "declined");
}

/** Housekeeping (see maintenance.ts). */
export async function expirePlanet(tx: Tx) {
  await tx`update public.friend_match_queue set status = 'expired' where status = 'searching' and expires_at < now()`;
  await tx`delete from public.friend_match_queue where started_at < now() - interval '1 day'`;
  const stale = await tx<MatchRow[]>`select * from public.friend_matches where status = 'open' and expires_at < now() limit 200`;
  for (const m of stale) await closeMatch(tx, m, "expired");
  // Closed intro chats disappear after 30 days; match records after 90 days.
  await tx`delete from public.conversations where kind = 'intro' and closed_at < now() - interval '30 days'`;
  await tx`delete from public.friend_matches where status <> 'open' and created_at < now() - interval '90 days'`;
}
