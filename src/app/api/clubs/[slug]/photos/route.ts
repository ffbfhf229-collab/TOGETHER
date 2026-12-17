import { z } from "zod";
import { handler } from "@/server/api";
import { clubPhotoSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { assertOwnMedia } from "@/server/profiles";
import { mediaUrl } from "@/server/storage";
import { audit } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";
import type { ClubPhoto } from "@/lib/types";

/** How many photos a club's gallery holds. */
const MAX_PHOTOS = 30;

type ClubAccess = { id: string; status: string; plan_active: boolean; role: string | null };

/** A club's photo gallery: visible like the club itself, edited by owner and managers. */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [c] = await tx<ClubAccess[]>`select id, status, plan_active, app.club_role(id) as role from public.clubs where slug = ${params.slug}`;
    const isStaff = user.role === "admin" || user.role === "moderator";
    if (!c || (!c.role && !isStaff && !(c.status === "verified" && c.plan_active))) throw notFound("Club not found.");
    const rows = await tx<{ id: string; media_id: string; caption: string; created_at: Date }[]>`
      select id, media_id, caption, created_at from public.club_photos
       where club_id = ${c.id} order by created_at desc limit ${MAX_PHOTOS}`;
    const items: ClubPhoto[] = rows.map((r) => ({ id: r.id, url: mediaUrl(r.media_id) ?? "", caption: r.caption, createdAt: r.created_at.toISOString() }));
    return { items, canManage: c.role === "owner" || c.role === "manager", max: MAX_PHOTOS };
  });
});

export const POST = handler({ auth: "member", body: clubPhotoSchema, limit: "upload" }, async ({ params, user, db, body }) => {
  if (body.caption) await checkText(body.caption, { context: "post", accountCreatedAt: user.createdAt, userId: user.id, field: "caption" });
  return db(async (tx) => {
    const [c] = await tx<ClubAccess[]>`select id, status, plan_active, app.club_role(id) as role from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.role !== "owner" && c.role !== "manager") throw forbidden("Only the owner and managers can add photos.");
    await assertOwnMedia(tx, user.id, body.mediaId, ["club_photo"]);
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from public.club_photos where club_id = ${c.id}`;
    if (n >= MAX_PHOTOS) throw badRequest(`The gallery holds up to ${MAX_PHOTOS} photos. Remove one first.`);
    const [used] = await tx`select 1 from public.club_photos where media_id = ${body.mediaId}`;
    if (used) throw badRequest("That photo is already in the gallery.");
    const [row] = await tx<{ id: string; created_at: Date }[]>`
      insert into public.club_photos (club_id, media_id, caption, added_by)
      values (${c.id}, ${body.mediaId}, ${body.caption}, ${user.id})
      returning id, created_at`;
    await audit(tx, user.id, "club.photo.add", { type: "club", id: c.id }, { photoId: row.id });
    const photo: ClubPhoto = { id: row.id, url: mediaUrl(body.mediaId) ?? "", caption: body.caption, createdAt: row.created_at.toISOString() };
    return { photo };
  });
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const id = z.uuid().safeParse(query.get("id"));
  if (!id.success) throw badRequest("Choose a photo to remove.");
  await db(async (tx) => {
    const [c] = await tx<ClubAccess[]>`select id, status, plan_active, app.club_role(id) as role from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.role !== "owner" && c.role !== "manager") throw forbidden("Only the owner and managers can remove photos.");
    const [gone] = await tx<{ media_id: string }[]>`delete from public.club_photos where id = ${id.data} and club_id = ${c.id} returning media_id`;
    if (!gone) throw notFound("Photo not found.");
    await audit(tx, user.id, "club.photo.remove", { type: "club", id: c.id }, { photoId: id.data });
  });
  return { ok: true };
});
