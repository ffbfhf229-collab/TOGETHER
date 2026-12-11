import { z } from "zod";
import { handler } from "@/server/api";
import { audit } from "@/server/notify";
import { notFound } from "@/server/errors";

export const GET = handler({ auth: "staff" }, async ({ db }) => {
  const rows = await db((tx) => tx`
    select i.id, i.name, i.icon, i.color, i.sort_order as "sortOrder", i.active,
           (select count(*)::int from public.user_interests ui where ui.interest_id = i.id) as members,
           (select count(*)::int from public.posts p where p.category_id = i.id) as posts
      from public.interests i order by i.sort_order, i.name`);
  return { items: rows };
});

const base = {
  name: z.string().trim().min(2).max(40),
  icon: z.string().trim().regex(/^[a-z0-9-]{2,40}$/, "Use a lucide icon name, e.g. gamepad-2"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  sortOrder: z.number().int().min(0).max(10000).default(100),
};

export const POST = handler({ auth: "admin", body: z.object({ id: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9-]{1,31}$/), ...base }) }, async ({ user, db, body }) => {
  await db(async (tx) => {
    await tx`insert into public.interests (id, name, icon, color, sort_order) values (${body.id}, ${body.name}, ${body.icon}, ${body.color}, ${body.sortOrder})`;
    await audit(tx, user.id, "admin.interest.create", { type: "interest", id: body.id }, body);
  });
  return { ok: true };
});

const patch = z.object({
  id: z.string(),
  name: base.name.optional(),
  icon: base.icon.optional(),
  color: base.color.optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  active: z.boolean().optional(),
});

export const PATCH = handler({ auth: "admin", body: patch }, async ({ user, db, body }) => {
  await db(async (tx) => {
    const set: Record<string, unknown> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.icon !== undefined) set.icon = body.icon;
    if (body.color !== undefined) set.color = body.color;
    if (body.sortOrder !== undefined) set.sort_order = body.sortOrder;
    if (body.active !== undefined) set.active = body.active;
    if (!Object.keys(set).length) return;
    const [r] = await tx`update public.interests set ${tx(set as Record<string, never>)} where id = ${body.id} returning id`;
    if (!r) throw notFound();
    await audit(tx, user.id, "admin.interest.update", { type: "interest", id: body.id }, set);
  });
  return { ok: true };
});
