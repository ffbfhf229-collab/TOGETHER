import { handler } from "@/server/api";
import { profileUpdateSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { setInterests, checkBio, assertOwnMedia } from "@/server/profiles";
import { mediaUrl } from "@/server/storage";
import { resolvePlace } from "@/server/places";
import { forbidden, badRequest, conflict } from "@/server/errors";
import { hasProfileExtras } from "@/lib/constants";
import type { Interest } from "@/lib/types";

/** The member's own editable profile, including private fields. */
export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  return db(async (tx) => {
    const [p] = await tx<{
      nickname: string; display_name: string | null; bio: string; avatar_id: string | null; cover_id: string | null; accent: string | null; city: string | null; city_id: number | null;
      country_code: string | null; languages: string[]; gender: string; goals: string[]; pinned_post_id: string | null; has_location: boolean;
      availability: string[];
    }[]>`
      select nickname, display_name, bio, avatar_id, cover_id, accent, city, city_id, country_code, languages, gender, goals, pinned_post_id, availability,
             geo_lat is not null as has_location
        from public.profiles where user_id = ${user.id}`;
    const interests = await tx<Interest[]>`
      select i.id, i.name, i.icon, i.color from public.user_interests ui join public.interests i on i.id = ui.interest_id
       where ui.user_id = ${user.id} order by i.sort_order`;
    return {
      profile: {
        nickname: p.nickname,
        displayName: p.display_name,
        bio: p.bio,
        avatarId: p.avatar_id,
        avatarUrl: mediaUrl(p.avatar_id),
        coverId: p.cover_id,
        coverUrl: mediaUrl(p.cover_id),
        accent: p.accent,
        city: p.city,
        cityId: p.city_id,
        countryCode: p.country_code,
        languages: p.languages,
        availability: p.availability,
        gender: p.gender,
        goals: p.goals,
        pinnedPostId: p.pinned_post_id,
        hasLocation: p.has_location,
        interests,
      },
    };
  });
});

export const PATCH = handler({ auth: "member", limit: "settings", body: profileUpdateSchema }, async ({ body, user, db }) => {
  const extras = hasProfileExtras(user.plan);
  if (!extras && (body.coverId || body.accent || body.pinnedPostId)) {
    throw forbidden("Cover images, accent colours and pinned posts are TOGETHER PREMIUM features.");
  }
  if (body.bio !== undefined) {
    checkBio(user.plan, body.bio);
    await checkText(body.bio, { context: "bio", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id, field: "bio" });
  }
  if (body.nickname) await checkText(body.nickname, { context: "name", field: "nickname" });
  if (body.displayName) await checkText(body.displayName, { context: "name", field: "displayName" });
  if (body.city) await checkText(body.city, { context: "name", field: "city" });
  await db(async (tx) => {
    if (body.nickname) {
      const [taken] = await tx`select 1 from public.profiles where lower(nickname) = lower(${body.nickname}) and user_id <> ${user.id}`;
      if (taken) throw conflict("This nickname is taken.", { nickname: "Taken" });
    }
    if (body.avatarId) await assertOwnMedia(tx, user.id, body.avatarId, ["avatar"]);
    if (body.coverId) await assertOwnMedia(tx, user.id, body.coverId, ["cover"]);
    if (body.pinnedPostId) {
      const [own] = await tx`select 1 from public.posts where id = ${body.pinnedPostId} and author_id = ${user.id} and status <> 'removed'`;
      if (!own) throw badRequest("You can only pin your own posts.");
    }
    const set: Record<string, unknown> = {};
    if (body.nickname !== undefined) set.nickname = body.nickname;
    if (body.displayName !== undefined) set.display_name = body.displayName || null;
    if (body.bio !== undefined) set.bio = body.bio;
    if (body.countryCode !== undefined) set.country_code = body.countryCode;
    if (body.city === null || body.cityId === null || body.countryCode === null) {
      set.city = null;
      set.city_id = null;
    } else if (body.city !== undefined || body.cityId !== undefined) {
      // Cities come from the list: an id from the picker, or a name that matches a known city.
      const [cur] = await tx<{ country_code: string | null }[]>`select country_code from public.profiles where user_id = ${user.id}`;
      const place = await resolvePlace(tx, { cityId: body.cityId, city: body.city, countryCode: body.countryCode ?? cur?.country_code ?? null });
      set.city = place.city;
      set.city_id = place.cityId;
      set.country_code = place.countryCode;
    }
    if (body.languages !== undefined) set.languages = body.languages;
    if (body.availability !== undefined) set.availability = body.availability;
    if (body.gender !== undefined) set.gender = body.gender;
    if (body.goals !== undefined) set.goals = body.goals;
    if (body.avatarId !== undefined) set.avatar_id = body.avatarId;
    if (body.coverId !== undefined) set.cover_id = body.coverId;
    if (body.accent !== undefined) set.accent = body.accent;
    if (body.pinnedPostId !== undefined) set.pinned_post_id = body.pinnedPostId;
    if (Object.keys(set).length) {
      await tx`update public.profiles set ${tx(set as Record<string, never>)} where user_id = ${user.id}`;
    }
    if (body.interests) await setInterests(tx, user.id, user.plan, body.interests);
  });
  return { ok: true };
});
