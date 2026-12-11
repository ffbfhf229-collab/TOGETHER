import { handler, requireGuardianConsent } from "@/server/api";
import { friendSearchSchema } from "@/lib/validation";
import { mediaUrl } from "@/server/storage";
import { badRequest } from "@/server/errors";
import type { FriendCard, Interest } from "@/lib/types";
import type { Plan } from "@/lib/constants";

type Row = {
  id: string; nickname: string; avatar_id: string | null; bio: string; city: string | null; country_code: string | null;
  languages: string[]; age: number; plan: Plan; show_city: boolean; show_age: boolean; interests: Interest[]; shared: string[];
  distance_km: number | null;
};

function bucket(km: number | null): string | null {
  if (km === null) return null;
  if (km < 10) return "Less than 10 km away";
  if (km < 25) return "About 20 km away";
  if (km < 50) return "About 40 km away";
  if (km < 100) return "Less than 100 km away";
  return "100+ km away";
}

/**
 * Find Friends. Strictly separated by age group: minors only ever see minors and
 * adults only adults. Invisible members, people who refuse requests, existing
 * friends, pending requests, blocks and recently skipped people never appear.
 */
export const POST = handler({ auth: "member", body: friendSearchSchema, limit: "friendSearch" }, async ({ body, user, db }) => {
  requireGuardianConsent(user);
  const groupMin = user.isMinor ? 13 : 18;
  const groupMax = user.isMinor ? 17 : 120;
  const ageMin = Math.min(groupMax, Math.max(groupMin, body.ageMin ?? groupMin));
  const ageMax = Math.max(ageMin, Math.min(groupMax, body.ageMax ?? groupMax));
  const gender = body.gender === "any" ? null : body.gender;
  const langs = body.languages?.length ? body.languages : null;
  const interests = body.interests?.length ? body.interests : null;

  return db(async (tx) => {
    const [me] = await tx<{ geo_lat: number | null; geo_lng: number | null; city: string | null; country_code: string | null; languages: string[] }[]>`
      select geo_lat, geo_lng, city, country_code, languages from public.profiles where user_id = ${user.id}`;
    if (body.distanceKm && (me.geo_lat === null || me.geo_lng === null)) {
      throw badRequest("Turn on approximate location to search by distance.", { distanceKm: "Location needed" });
    }
    const distance = tx`case when ${me.geo_lat}::float8 is not null and pr.geo_lat is not null then
        6371 * 2 * asin(sqrt(power(sin(radians(pr.geo_lat - ${me.geo_lat}::float8) / 2), 2)
          + cos(radians(${me.geo_lat}::float8)) * cos(radians(pr.geo_lat)) * power(sin(radians(pr.geo_lng - ${me.geo_lng}::float8) / 2), 2)))
      end`;
    const rows = await tx<Row[]>`
      select * from (
        select pr.user_id as id, pr.nickname, pr.avatar_id, pr.bio, pr.city, pr.country_code, pr.languages, m.age, m.plan,
               coalesce(ps.show_city, true) as show_city, coalesce(ps.show_age, true) as show_age,
               coalesce((select json_agg(json_build_object('id', i.id, 'name', i.name, 'icon', i.icon, 'color', i.color) order by i.sort_order)
                           from public.user_interests ui join public.interests i on i.id = ui.interest_id where ui.user_id = pr.user_id), '[]'::json) as interests,
               coalesce((select array_agg(ui.interest_id) from public.user_interests ui
                          where ui.user_id = pr.user_id
                            and ui.interest_id in (select interest_id from public.user_interests where user_id = ${user.id})), '{}') as shared,
               ${distance} as distance_km,
               m.last_active_at, pr.goals,
               (select count(*) from public.friendships f1
                  join public.friendships f2 on (case when f1.user_a = ${user.id} then f1.user_b else f1.user_a end)
                                              = (case when f2.user_a = pr.user_id then f2.user_b else f2.user_a end)
                 where ${user.id} in (f1.user_a, f1.user_b) and pr.user_id in (f2.user_a, f2.user_b)) as mutual,
               coalesce(ps.friend_requests_from, 'everyone') as requests_from
          from public.profiles pr
          join public.members m on m.id = pr.user_id
          left join public.user_privacy_settings ps on ps.user_id = pr.user_id
         where pr.user_id <> ${user.id}
           and pr.onboarding_completed_at is not null
           and m.status = 'active' and not m.needs_guardian
           and m.is_minor = ${user.isMinor}
           and m.age between ${ageMin} and ${ageMax}
           and not coalesce(ps.invisible, false)
           and coalesce(ps.friend_requests_from, 'everyone') <> 'nobody'
           and coalesce(ps.profile_visibility, 'everyone') <> 'only_me'
           and not exists (select 1 from public.friendships f where f.user_a = least(pr.user_id, ${user.id}::uuid) and f.user_b = greatest(pr.user_id, ${user.id}::uuid))
           and not exists (select 1 from public.friend_requests r where r.status = 'pending'
                            and ((r.from_user = ${user.id} and r.to_user = pr.user_id) or (r.from_user = pr.user_id and r.to_user = ${user.id})))
           and not exists (select 1 from public.blocks b where (b.blocker_id = ${user.id} and b.blocked_id = pr.user_id) or (b.blocker_id = pr.user_id and b.blocked_id = ${user.id}))
           and not exists (select 1 from public.friend_search_actions a where a.user_id = ${user.id} and a.target_id = pr.user_id
                            and (a.action = 'request' or a.created_at > now() - interval '30 days'))
           and (${body.countryCode ?? null}::text is null or pr.country_code = ${body.countryCode ?? null}::text)
           and (${body.city ?? null}::text is null or lower(pr.city) = lower(${body.city ?? null}::text))
           and (${langs}::text[] is null or pr.languages && ${langs}::text[])
           and (${gender}::text is null or pr.gender = ${gender}::text)
           and (${interests}::text[] is null or exists (select 1 from public.user_interests ui where ui.user_id = pr.user_id and ui.interest_id = any(${interests}::text[])))
      ) c
      where (c.requests_from <> 'friends_of_friends' or c.mutual > 0)
        and (${body.distanceKm ?? null}::int is null or (c.distance_km is not null and c.distance_km <= ${body.distanceKm ?? null}::int))
      order by
        cardinality(c.shared) * 3
        + (case when c.city is not null and lower(c.city) = lower(${me.city ?? ""}) then 2 else 0 end)
        + (case when c.languages && ${me.languages}::text[] then 1.5 else 0 end)
        + (case when c.last_active_at > now() - interval '3 days' then 1.5 when c.last_active_at > now() - interval '14 days' then 0.5 else 0 end)
        + (case when 'find_friends' = any(c.goals) then 1 else 0 end)
        + least(c.mutual, 3)
        desc, random()
      limit 20`;
    const items: FriendCard[] = rows.map((r) => ({
      id: r.id,
      nickname: r.nickname,
      avatarUrl: mediaUrl(r.avatar_id),
      age: r.show_age ? r.age : null,
      city: r.show_city ? r.city : null,
      countryCode: r.country_code,
      bio: r.bio,
      interests: r.interests,
      sharedInterests: r.shared,
      languages: r.languages,
      distance: user.isMinor ? null : bucket(r.distance_km),
      plan: r.plan,
    }));
    return { items };
  });
});
