import { handler, requireGuardianConsent } from "@/server/api";
import { assertVerificationRequirable } from "@/server/verification";
import { postSchema } from "@/lib/validation";
import { checkText, autoReport } from "@/server/moderation";
import { postsThisWeek } from "@/server/posts";
import { publish } from "@/server/realtime";
import { badRequest, forbidden, paymentRequired } from "@/server/errors";
import { postsPerWeek, TEAM_POST_TYPES, type PostType } from "@/lib/constants";

export const POST = handler({ auth: "member", body: postSchema, limit: "post" }, async ({ body, user, db }) => {
  requireGuardianConsent(user);
  const type = body.type as PostType;
  const isTeam = TEAM_POST_TYPES.includes(type);
  if (isTeam && body.requiresVerification) assertVerificationRequirable();
  const text = [body.title ?? "", body.body, body.tags.join(" "), body.activity ?? "", body.scheduleText ?? ""].join("\n");
  const { flagged } = await checkText(text, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id });

  // Team searches stay inside the author's age group.
  let ageMin = body.ageMin ?? null;
  let ageMax = body.ageMax ?? null;
  if (isTeam) {
    if (user.isMinor) {
      ageMin = Math.max(13, ageMin ?? 13);
      ageMax = Math.min(17, ageMax ?? 17);
    } else {
      ageMin = Math.max(18, ageMin ?? 18);
      ageMax = ageMax ?? null;
    }
    if (ageMax !== null && ageMin > ageMax) throw badRequest("The age range doesn't fit your age group.", { ageMin: "Invalid range" });
  } else {
    ageMin = null;
    ageMax = null;
  }

  const id = await db(async (tx) => {
    if (type === "community_announcement") {
      const [r] = await tx`select app.community_role(${body.communityId!}) as role`;
      if (!r || !["owner", "moderator"].includes(r.role)) throw forbidden("Only owners and moderators can post announcements.");
    }
    if (type === "community_post") {
      // Active members only; a community can keep posting to its moderators.
      const [c] = await tx<{ status: string; post_policy: string; role: string | null; member: boolean }[]>`
        select c.status, c.post_policy, app.community_role(c.id) as role,
               exists (select 1 from public.community_members m where m.community_id = c.id and m.user_id = ${user.id} and m.status = 'active') as member
          from public.communities c where c.id = ${body.communityId!}`;
      if (!c || !c.member) throw forbidden("Join the community to post in it.");
      if (c.status !== "active") throw forbidden("This community isn't accepting posts right now.");
      if (c.post_policy === "moderators" && !["owner", "moderator"].includes(c.role ?? "")) throw forbidden("In this community only moderators can post.");
    }
    if (type !== "club_announcement") {
      const limit = postsPerWeek(user.plan);
      if (limit !== null) {
        const week = await postsThisWeek(tx, user.id);
        if (week.n >= limit) {
          const next = week.oldest ? new Date(week.oldest.getTime() + 7 * 86400_000) : new Date();
          throw paymentRequired(
            `You've used your ${limit} posts for this week. You can post again on ${next.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}, or upgrade for more.`,
          );
        }
      }
    }
    let club: { name: string; slug: string } | null = null;
    if (type === "club_announcement") {
      const [c] = await tx`select name, slug, status, plan_active, app.club_role(id) as role from public.clubs where id = ${body.clubId!}`;
      if (!c || !["owner", "manager"].includes(c.role)) throw forbidden("Only club owners and managers can post club announcements.");
      if (c.status !== "verified" || !c.plan_active) throw forbidden("Your club must be verified and have an active Club plan.");
      club = { name: c.name, slug: c.slug };
    }
    if (body.categoryId) {
      const [cat] = await tx`select 1 from public.interests where id = ${body.categoryId} and active`;
      if (!cat) throw badRequest("Choose a valid category.", { categoryId: "Unknown category" });
    }
    if (body.mediaIds.length) {
      const media = await tx<{ id: string; kind: string }[]>`
        select m.id, m.kind from public.media m
         where m.id = any(${body.mediaIds}::uuid[]) and m.owner_id = ${user.id} and m.purpose = 'post'
           and not exists (select 1 from public.post_media pm where pm.media_id = m.id)`;
      if (media.length !== new Set(body.mediaIds).size) throw badRequest("Some files were not found. Upload them again.");
      const videos = media.filter((m) => m.kind === "video").length;
      if (videos > 1 || (videos === 1 && media.length > 1)) throw badRequest("A post can have one video, or up to 10 photos.");
    }
    const [settings] = await tx<{ posts_visibility: "everyone" | "friends" | "only_me" }[]>`
      select posts_visibility from public.user_privacy_settings where user_id = ${user.id}`;
    const [profile] = await tx<{ city: string | null; country_code: string | null }[]>`
      select city, country_code from public.profiles where user_id = ${user.id}`;
    const inCommunity = type === "community_announcement" || type === "community_post";
    const realType: PostType = type === "text" && body.mediaIds.length
      ? (await tx`select kind from public.media where id = ${body.mediaIds[0]}`)[0]?.kind === "video" ? "video" : "photo"
      : type;

    const [post] = await tx<{ id: string }[]>`
      insert into public.posts (author_id, type, title, body, category_id, tags, city, country_code, visibility,
                                community_id, club_id, activity, spots, age_min, age_max, skill_level, schedule_text,
                                event_at, author_is_minor, requires_verification)
      values (${user.id}, ${realType}, ${body.title ?? null}, ${body.body}, ${body.categoryId ?? null}, ${body.tags}::text[],
              ${body.city ?? profile?.city ?? null}, ${body.countryCode ?? profile?.country_code ?? null},
              ${inCommunity ? "everyone" : (body.visibility ?? settings?.posts_visibility ?? "everyone")},
              ${inCommunity ? body.communityId! : null}, ${type === "club_announcement" ? body.clubId! : null},
              ${isTeam ? (body.activity ?? null) : null}, ${isTeam ? (body.spots ?? null) : null}, ${ageMin}, ${ageMax},
              ${isTeam ? (body.skillLevel ?? "any") : null}, ${isTeam ? (body.scheduleText ?? null) : null},
              ${isTeam && body.eventAt ? body.eventAt : null}, ${user.isMinor}, ${isTeam && body.requiresVerification})
      returning id`;
    if (type === "question") await tx`update public.posts set question_category = ${body.questionCategory ?? "other"} where id = ${post.id}`;
    for (const [i, mediaId] of body.mediaIds.entries()) {
      await tx`insert into public.post_media (post_id, media_id, position) values (${post.id}, ${mediaId}, ${i})`;
    }
    if (flagged) await autoReport(tx, { type: "post", id: post.id, userId: user.id }, flagged);
    if (club && !flagged) {
      // Tell the club's members (who want club news) about the announcement.
      const preview = (body.title || body.body).replace(/\s+/g, " ").slice(0, 90);
      // (No INSERT … RETURNING here: row-level security hides other members'
      // notifications from the author, so the recipients are selected first.)
      const to = (await tx<{ user_id: string }[]>`
        select cm.user_id from public.club_members cm
         where cm.club_id = ${body.clubId!} and cm.status = 'active' and cm.user_id <> ${user.id}
           and app.wants_notification(cm.user_id, 'clubs')
           and not app.is_blocked_between(cm.user_id, ${user.id})`).map((r) => r.user_id);
      if (to.length) {
        await tx`
          insert into public.notifications (user_id, type, actor_id, entity_type, entity_id, data)
          select u, 'club_announcement', ${user.id}, 'post', ${post.id}, ${tx.json({ name: club.name, slug: club.slug, preview })}
            from unnest(${to}::uuid[]) as u`;
      }
      for (let i = 0; i < to.length; i += 150) {
        await publish(tx, { to: to.slice(i, i + 150), type: "notification", data: { type: "club_announcement" } });
      }
    }
    return post.id;
  });
  return { id };
});
