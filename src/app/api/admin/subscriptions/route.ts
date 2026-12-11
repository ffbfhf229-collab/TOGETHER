import { z } from "zod";
import { handler } from "@/server/api";
import { stripe, syncSubscription } from "@/server/billing";
import { audit } from "@/server/notify";
import { asSystem } from "@/server/db";
import { notFound, badRequest } from "@/server/errors";

export const GET = handler({ auth: "admin" }, async ({ db, query }) => {
  const status = query.get("status");
  const plan = query.get("plan");
  return db(async (tx) => {
    const subscriptions = await tx`
      select s.id, s.plan, s.source, s.status, s.current_period_end, s.cancel_at_period_end, s.created_at, s.stripe_subscription_id, s.note,
             pr.nickname, u.email, c.name as club_name
        from public.subscriptions s
        left join public.users u on u.id = s.user_id
        left join public.profiles pr on pr.user_id = s.user_id
        left join public.clubs c on c.id = s.club_id
       where (${status}::text is null or s.status = ${status}::text) and (${plan}::text is null or s.plan = ${plan}::text)
       order by s.created_at desc limit 200`;
    const payments = await tx`
      select p.id, p.kind, p.plan, p.amount_cents, p.currency, p.status, p.description, p.created_at, pr.nickname
        from public.payments p left join public.profiles pr on pr.user_id = p.user_id
       order by p.created_at desc limit 100`;
    return { subscriptions, payments };
  });
});

const schema = z.object({ id: z.uuid(), action: z.enum(["cancel_now", "cancel_at_period_end", "resync"]) });

export const PATCH = handler({ auth: "admin", body: schema }, async ({ user, body }) => {
  const [row] = await asSystem((tx) => tx<{ stripe_subscription_id: string | null; source: string }[]>`
    select stripe_subscription_id, source from public.subscriptions where id = ${body.id}`);
  if (!row) throw notFound();
  if (row.source !== "stripe" || !row.stripe_subscription_id) throw badRequest("Granted plans are revoked on the member's page.");
  const s = stripe();
  const sub =
    body.action === "cancel_now" ? await s.subscriptions.cancel(row.stripe_subscription_id)
    : body.action === "cancel_at_period_end" ? await s.subscriptions.update(row.stripe_subscription_id, { cancel_at_period_end: true })
    : await s.subscriptions.retrieve(row.stripe_subscription_id);
  await syncSubscription(sub);
  await asSystem((tx) => audit(tx, user.id, `admin.subscription.${body.action}`, { type: "subscription", id: body.id }), user.id);
  return { ok: true };
});
