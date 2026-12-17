import { handler, requireGuardianConsent } from "@/server/api";
import { assertVerifiedParticipant } from "@/server/verification";
import { applicationSchema } from "@/lib/validation";
import { getPost, viewerOf } from "@/server/posts";
import { checkText } from "@/server/moderation";
import { notify } from "@/server/notify";
import { mediaUrl } from "@/server/storage";
import { notFound, forbidden, conflict } from "@/server/errors";
import type { Application } from "@/lib/types";
import type { Plan } from "@/lib/constants";

/** Applications for a team post — visible to the author only. */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [p] = await tx`select author_id from public.posts where id = ${params.id}`;
    if (!p) throw notFound();
    if (p.author_id !== user.id) throw forbidden("Only the author sees applications.");
    const rows = await tx<{ id: string; status: Application["status"]; message: string; created_at: Date; applicant_id: string; nickname: string; avatar_id: string | null; plan: Plan; age: number; show_age: boolean; city: string | null; show_city: boolean }[]>`
      select a.id, a.status, a.message, a.created_at, a.applicant_id, pr.nickname, pr.avatar_id, m.plan, m.age,
             coalesce(ps.show_age, true) as show_age, pr.city, coalesce(ps.show_city, true) as show_city
        from public.post_applications a
        join public.profiles pr on pr.user_id = a.applicant_id
        join public.members m on m.id = a.applicant_id
        left join public.user_privacy_settings ps on ps.user_id = a.applicant_id
       where a.post_id = ${params.id} and a.status <> 'withdrawn'
       order by (a.status = 'pending') desc, a.created_at desc`;
    const items: Application[] = rows.map((r) => ({
      id: r.id,
      status: r.status,
      message: r.message,
      createdAt: r.created_at.toISOString(),
      applicant: { id: r.applicant_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan, age: r.show_age ? r.age : null, city: r.show_city ? r.city : null },
    }));
    return { items };
  });
});

export const POST = handler({ auth: "member", body: applicationSchema, limit: "apply" }, async ({ params, user, db, body }) => {
  requireGuardianConsent(user);
  await checkText(body.message, { context: "application", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id, field: "message" });
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post || !post.team) throw notFound("This team post doesn't exist.");
    const [gate] = await tx<{ requires_verification: boolean; age_min: number | null }[]>`select requires_verification, age_min from public.posts where id = ${params.id}`;
    if (gate?.requires_verification) await assertVerifiedParticipant(tx, user, { adultsOnly: (gate.age_min ?? 0) >= 18 });
    const [existing] = await tx`select status from public.post_applications where post_id = ${params.id} and applicant_id = ${user.id}`;
    if (existing && existing.status !== "withdrawn") throw conflict("You already applied.");
    // canApply covers withdrawn applications too, so re-applying is checked like a first application.
    if (!post.viewer.canApply) {
      if (post.viewer.isAuthor) throw forbidden("This is your own post.");
      if (post.status !== "active") throw forbidden("This post is closed.");
      if (post.team.spots !== null && post.counts.accepted >= post.team.spots) throw forbidden("All spots are taken.");
      throw forbidden("This post is for a different age range.");
    }
    const [a] = await tx<{ id: string }[]>`
      insert into public.post_applications (post_id, applicant_id, message)
      values (${params.id}, ${user.id}, ${body.message})
      on conflict (post_id, applicant_id) do update set status = 'pending', message = excluded.message, created_at = now(), decided_at = null
      returning id`;
    await notify(tx, { userId: post.author.id, type: "application", actorId: user.id, entityType: "post", entityId: post.id, data: { title: post.title } });
    return { id: a.id, status: "pending" };
  });
});
