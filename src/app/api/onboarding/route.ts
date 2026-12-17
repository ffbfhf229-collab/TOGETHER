import { handler } from "@/server/api";
import { onboardingSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { setInterests, checkBio, assertOwnMedia } from "@/server/profiles";
import { resolvePlace } from "@/server/places";

export const POST = handler({ auth: "user", body: onboardingSchema }, async ({ body, user, db }) => {
  checkBio(user.plan, body.bio);
  await checkText(body.bio, { context: "bio", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id, field: "bio" });
  if (body.city) await checkText(body.city, { context: "name", field: "city" });
  await db(async (tx) => {
    if (body.avatarId) await assertOwnMedia(tx, user.id, body.avatarId, ["avatar"]);
    const place = await resolvePlace(tx, { cityId: body.cityId, city: body.city, countryCode: body.countryCode });
    await tx`
      update public.profiles set
        city = ${place.city}, city_id = ${place.cityId}, country_code = ${place.countryCode}, languages = ${body.languages}::text[],
        gender = ${body.gender}, bio = ${body.bio}, goals = ${body.goals}::text[],
        avatar_id = coalesce(${body.avatarId ?? null}::uuid, avatar_id),
        onboarding_completed_at = coalesce(onboarding_completed_at, now())
      where user_id = ${user.id}`;
    await setInterests(tx, user.id, user.plan, body.interests);
  });
  return { ok: true };
});
