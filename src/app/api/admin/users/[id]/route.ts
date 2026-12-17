import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { mediaUrl } from "@/server/storage";
import { notify, audit } from "@/server/notify";
import { sendMail } from "@/server/mail";
import { birthDateSchema } from "@/lib/validation";
import { notFound, forbidden, badRequest } from "@/server/errors";

export const GET = handler({ auth: "staff" }, async ({ params, db }) => {
  return db(async (tx) => {
    const [u] = await tx`
      select u.id, u.email, u.role, u.status, u.status_reason, u.suspended_until, u.plan, u.birth_date, u.age_verified,
             u.email_verified_at, u.guardian_email, u.guardian_consent_at, u.created_at, u.last_active_at, u.stripe_customer_id,
             m.age, m.is_minor, m.needs_guardian,
             pr.nickname, pr.bio, pr.city, pr.country_code, pr.avatar_id, pr.languages
        from public.users u join public.members m on m.id = u.id left join public.profiles pr on pr.user_id = u.id
       where u.id = ${params.id}`;
    if (!u) throw notFound("Member not found.");
    const subscriptions = await tx`
      select id, plan, source, status, current_period_end, cancel_at_period_end, club_id, note, created_at from public.subscriptions
       where user_id = ${u.id} order by created_at desc limit 20`;
    const reports = await tx`
      select r.id, r.reason, r.target_type, r.status, r.details, r.created_at, rp.nickname as reporter
        from public.reports r left join public.profiles rp on rp.user_id = r.reporter_id
       where r.target_user_id = ${u.id} order by r.created_at desc limit 30`;
    const history = await tx`
      select a.action, a.details, a.created_at, ap.nickname as actor from public.audit_log a left join public.profiles ap on ap.user_id = a.actor_id
       where (a.target_type = 'user' and a.target_id = ${u.id}::text) order by a.created_at desc limit 30`;
    const [counts] = await tx`
      select (select count(*)::int from public.posts where author_id = ${u.id}) as posts,
             (select count(*)::int from public.comments where author_id = ${u.id}) as comments,
             (select count(*)::int from public.friendships where user_a = ${u.id} or user_b = ${u.id}) as friends,
             (select count(*)::int from public.blocks where blocked_id = ${u.id}) as blocked_by`;
    return { user: { ...u, avatarUrl: mediaUrl(u.avatar_id) }, subscriptions, reports, history, counts };
  });
});

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("suspend"), days: z.number().int().min(1).max(365), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("ban"), reason: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal("reinstate") }),
  z.object({ action: z.literal("role"), role: z.enum(["user", "moderator", "admin"]) }),
  z.object({ action: z.literal("grant_plan"), plan: z.enum(["premium"]).default("premium"), days: z.number().int().min(1).max(3650), note: z.string().trim().max(200).default("") }),
  z.object({ action: z.literal("revoke_plan"), subscriptionId: z.uuid() }),
  z.object({ action: z.literal("verify_age"), verified: z.boolean() }),
  z.object({ action: z.literal("birth_date"), birthDate: birthDateSchema }),
  z.object({ action: z.literal("verify_email") }),
]);

const ADMIN_ONLY = new Set(["role", "grant_plan", "revoke_plan", "birth_date"]);

export const PATCH = handler({ auth: "staff", body: schema }, async ({ params, user, db, body }) => {
  if (ADMIN_ONLY.has(body.action) && user.role !== "admin") throw forbidden("Administrators only.");
  if (params.id === user.id && body.action !== "verify_age") throw badRequest("You can't change your own account here.");
  const result = await db(async (tx) => {
    const [t] = await tx<{ id: string; email: string; role: string; status: string; nickname: string | null }[]>`
      select u.id, u.email, u.role, u.status, pr.nickname from public.users u left join public.profiles pr on pr.user_id = u.id where u.id = ${params.id}`;
    if (!t) throw notFound("Member not found.");
    if (t.role === "admin" && user.role !== "admin") throw forbidden("Only administrators can act on administrators.");
    let mail: { subject: string; heading: string; lines: string[] } | null = null;
    switch (body.action) {
      case "suspend":
        await tx`update public.users set status = 'suspended', suspended_until = now() + make_interval(days => ${body.days}), status_reason = ${body.reason} where id = ${t.id}`;
        await notify(tx, { userId: t.id, type: "account_status", data: { status: "suspended", days: body.days, reason: body.reason } });
        mail = { subject: "Your TOGETHER account is suspended", heading: "Account suspended", lines: [`Your account is suspended for ${body.days} day(s). You can still sign in and read, but not post or message.`, `Reason: ${body.reason}`, "If you think this is a mistake, reply to this e-mail."] };
        break;
      case "ban":
        await tx`update public.users set status = 'banned', suspended_until = null, status_reason = ${body.reason} where id = ${t.id}`;
        mail = { subject: "Your TOGETHER account was closed", heading: "Account closed", lines: ["Your account was closed for serious or repeated violations of our Community Guidelines.", `Reason: ${body.reason}`, "If you think this is a mistake, reply to this e-mail within 30 days."] };
        break;
      case "reinstate":
        await tx`update public.users set status = 'active', suspended_until = null, status_reason = null where id = ${t.id}`;
        await notify(tx, { userId: t.id, type: "account_status", data: { status: "active" } });
        break;
      case "role":
        await tx`update public.users set role = ${body.role} where id = ${t.id}`;
        break;
      case "grant_plan":
        await tx`
          insert into public.subscriptions (user_id, plan, source, status, current_period_end, granted_by, note)
          values (${t.id}, ${body.plan}, 'admin_grant', 'active', now() + make_interval(days => ${body.days}), ${user.id}, ${body.note || null})`;
        await notify(tx, { userId: t.id, type: "subscription", data: { plan: body.plan, status: "active", active: true, granted: true, days: body.days } });
        break;
      case "revoke_plan": {
        const [s] = await tx`update public.subscriptions set status = 'canceled', canceled_at = now()
                              where id = ${body.subscriptionId} and user_id = ${t.id} and source = 'admin_grant' returning id`;
        if (!s) throw badRequest("Only plans granted by TOGETHER can be revoked here. Stripe subscriptions are managed under Subscriptions.");
        break;
      }
      case "verify_age":
        await tx`update public.users set age_verified = ${body.verified} where id = ${t.id}`;
        break;
      case "birth_date":
        await tx`update public.users set birth_date = ${body.birthDate}, age_verified = true where id = ${t.id}`;
        break;
      case "verify_email":
        await tx`update public.users set email_verified_at = coalesce(email_verified_at, now()) where id = ${t.id}`;
        break;
    }
    await audit(tx, user.id, `admin.user.${body.action}`, { type: "user", id: t.id }, { ...body });
    return { target: t, mail };
  });
  if (body.action === "ban" || body.action === "birth_date") {
    // Sign the member out everywhere (a new birth date changes their age group).
    await asSystem((tx) => tx`delete from public.sessions where user_id = ${params.id}`);
  }
  if (result.mail) {
    await sendMail({ to: result.target.email, ...result.mail }).catch((e) => console.error("[mail]", e));
  }
  return { ok: true };
});
