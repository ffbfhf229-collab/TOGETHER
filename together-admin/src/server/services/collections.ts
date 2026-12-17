import "server-only";
import { z } from "zod";
import { sql, tx, json } from "../db";
import { audit } from "../audit";
import { conflict, notFound, zReason } from "../http";

export const collectionQuery = z.object({
  kind: z.enum(["clubs", "communities", "promotions"]),
  q: z.string().trim().max(80).default(""),
  status: z.string().max(30).default("all"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
export const collectionAction = z.object({
  kind: z.enum(["clubs", "communities", "promotions"]), id: z.uuid(),
  action: z.enum(["suspend", "reinstate", "cancel"]),
  expectedStatus: z.string().max(30), reason: zReason,
}).strict();

export async function listCollections(query: z.infer<typeof collectionQuery>) {
  const s = sql(), { kind, status, page } = query;
  const like = `%${query.q.replace(/[%_\\]/g, "\\$&")}%`;
  // Identifiers come only from the closed enum above; values remain parameters.
  const source = kind === "promotions" ? s`
    select p.id, coalesce(p.label, p.target_type || ' promotion') as name, p.status,
      op.nickname as owner, p.created_at, p.ends_at, p.amount_cents,
      null::int as member_count, p.target_type as detail
    from public.promotions p left join public.profiles op on op.user_id = p.user_id`
    : s`select c.id, c.name, c.status, op.nickname as owner, c.created_at,
      null::timestamptz as ends_at, null::int as amount_cents, c.member_count,
      ${kind === "clubs" ? s`c.city` : s`c.visibility`} as detail
      from ${s('public.' + kind)} c left join public.profiles op on op.user_id = c.owner_id`;
  const where = s`(${status} = 'all' or status = ${status}) and (name ilike ${like} or coalesce(owner, '') ilike ${like})`;
  const [items, [count]] = await Promise.all([
    s`select * from (${source}) records where ${where} order by created_at desc, id desc limit 25 offset ${(page - 1) * 25}`,
    s`select count(*)::int as total from (${source}) records where ${where}`,
  ]);
  return { items, total: count.total, pageSize: 25 };
}

export async function manageCollection(body: z.infer<typeof collectionAction>, actor: { adminId: string; ip: string }) {
  return tx(async t => {
    const table = t('public.' + body.kind);
    const [before] = await t`select * from ${table} where id = ${body.id} for update`;
    if (!before) throw notFound();
    if (before.status !== body.expectedStatus) throw conflict('This record changed. Refresh the list before trying again.');
    let status: string;
    if (body.kind === 'promotions') {
      // Payment activation/refunds remain exclusively in the existing billing flows.
      if (body.action !== 'cancel' || before.status !== 'active') throw conflict('Only an active promotion can be stopped.');
      status = 'cancelled';
      await t`update public.promotions set status = ${status}, ends_at = least(coalesce(ends_at, now()), now()) where id = ${body.id}`;
    } else {
      if (body.action === 'suspend' && before.status !== 'suspended') status = 'suspended';
      else if (body.action === 'reinstate' && before.status === 'suspended') {
        status = 'active';
        if (body.kind === 'clubs') {
          const [verification] = await t`select status from public.club_verifications where club_id = ${body.id} order by created_at desc, id desc limit 1`;
          if (!before.verified_at || verification?.status !== 'approved') throw conflict('Club verification must be completed through the existing verification review before reinstatement.');
          status = 'verified';
        }
      } else throw conflict('This action is not available for the current status.');
      // Owner authentication is enforced by ownerRoute; scope the system actor to this transaction.
      await t`select set_config('app.ctx', 'system', true)`;
      await t`update ${table} set status = ${status}, status_reason = ${status === 'suspended' ? body.reason : null} where id = ${body.id}`;
      if (before.owner_id) await t`insert into public.notifications (user_id, type, entity_type, entity_id, data)
        values (${before.owner_id}, ${body.kind === 'clubs' ? 'club_status' : 'content_removed'}, ${body.kind === 'clubs' ? 'club' : 'community'}, ${body.id},
        ${json({ name: before.name, title: before.name, slug: before.slug, status, reason: body.reason, kind: body.kind === 'clubs' ? 'club' : 'community' })})`;
    }
    const details = { previousStatus: before.status, status, via: 'together_admin' };
    await audit(t, { ...actor, action: `${body.kind}.${body.action}`, targetType: body.kind, targetId: body.id, reason: body.reason, metadata: details });
    await t`insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (null, ${'owner.' + body.kind + '.' + body.action}, ${body.kind}, ${body.id}, ${json({ ...details, reason: body.reason })})`;
    return { ok: true, status };
  });
}
