import { handler } from "@/server/api";
import { onboardingSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { setInterests, checkBio, assertOwnMedia } from "@/server/profiles";

export const POST = handler({ auth: "user", body: onboardingSchema }, async ({ body, user, db }) => {
  checkBio(user.plan, body.bio);
  await checkText(body.bio, { context: "bio", isMinor: user.isMinor, accountCreatedAt: user.createdAt, field: "bio" });
  await checkText(body.city, { context: "name", field: "city" });
  await db(async (tx) => {
    if (body.avatarId) await assertOwnMedia(tx, user.id, body.avatarId, ["avatar"]);
    await tx`
      update public.profiles set
        city = ${body.city}, country_code = ${body.countryCode}, languages = ${body.languages}::text[],
        gender = ${body.gender}, bio = ${body.bio}, goals = ${body.goals}::text[],
        avatar_id = coalesce(${body.avatarId ?? null}::uuid, avatar_id),
        onboarding_completed_at = coalesce(onboarding_completed_at, now())
      where user_id = ${user.id}`;
    await setInterests(tx, user.id, user.plan, body.interests);
  });
  return { ok: true };
});
