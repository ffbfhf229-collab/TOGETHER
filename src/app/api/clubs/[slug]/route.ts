import { handler } from "@/server/api";
import { clubUpdateSchema } from "@/lib/validation";
import { clubSelect, toClub, type ClubRow } from "@/server/groups";
import { checkText } from "@/server/moderation";
import { assertOwnMedia } from "@/server/profiles";
import { mediaUrl } from "@/server/storage";
import { notify } from "@/server/notify";
import { notFound, forbidden } from "@/server/errors";
import type { ClubDetail, ScheduleItem } from "@/lib/types";
import type { Plan } from "@/lib/constants";

type DetailRow = ClubRow & {
  venue_name: string; venue_address: string; schedule: ScheduleItem[]; contact_email: string; contact_phone: string | null;
  website: string | null; organization_name: string; organization_type: string; verified_at: Date | null; status_reason: string | null;
  owner_id: string | null; owner_nickname: string | null; owner_avatar: string | null; owner_plan: Plan | null;
  membership_info: string; activities: string[];
};

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [r] = await tx<DetailRow[]>`
      select x.*, cl.venue_name, cl.venue_address, cl.schedule, cl.contact_email, cl.contact_phone, cl.website,
             cl.organization_name, cl.organization_type, cl.verified_at, cl.status_reason, cl.owner_id,
             cl.membership_info, cl.activities,
             pr.nickname as owner_nickname, pr.avatar_id as owner_avatar, m.plan as owner_plan
        from (${clubSelect(tx, user.id)} where cl.slug = ${params.slug}) x
        join public.clubs cl on cl.id = x.id
        left join public.profiles pr on pr.user_id = cl.owner_id
        left join public.members m on m.id = cl.owner_id`;
    if (!r) throw notFound("Club not found.");
    const isStaff = user.role === "admin" || user.role === "moderator";
    const isManager = r.my_role === "owner" || r.my_role === "manager";
    const publicNow = r.status === "verified" && r.plan_active;
    if (!publicNow && !r.my_role && !isStaff) throw notFound("Club not found.");
    let verification: ClubDetail["verification"] = null;
    if (r.my_role === "owner" || isStaff) {
      const [v] = await tx<{ status: string; decision_reason: string | null; created_at: Date }[]>`
        select status, decision_reason, created_at from public.club_verifications where club_id = ${r.id} order by created_at desc limit 1`;
      if (v) verification = { status: v.status, decisionReason: v.decision_reason, createdAt: v.created_at.toISOString() };
    }
    const detail: ClubDetail = {
      ...toClub(r),
      venueName: r.venue_name,
      // The official address is only published once the club is verified.
      venueAddress: r.status === "verified" || isManager || isStaff ? r.venue_address : null,
      schedule: r.schedule ?? [],
      membershipInfo: r.membership_info,
      activities: r.activities ?? [],
      contactEmail: r.contact_email,
      contactPhone: r.contact_phone,
      website: r.website,
      organizationName: r.organization_name,
      organizationType: r.organization_type,
      verifiedAt: r.verified_at?.toISOString() ?? null,
      statusReason: r.my_role === "owner" || isStaff ? r.status_reason : null,
      owner: r.owner_id && r.owner_nickname ? { id: r.owner_id, nickname: r.owner_nickname, avatarUrl: mediaUrl(r.owner_avatar), plan: r.owner_plan ?? "free" } : null,
      verification,
    };
    let requestCount = 0;
    if (isManager) {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from public.club_members where club_id = ${r.id} and status = 'pending'`;
      requestCount = n;
    }
    return { club: detail, canManage: isManager, isOwner: r.my_role === "owner", requestCount };
  });
});

export const PATCH = handler({ auth: "member", limit: "manage", body: clubUpdateSchema }, async ({ params, user, db, body }) => {
  if (body.description) await checkText(body.description, { context: "post", accountCreatedAt: user.createdAt, field: "description" });
  if (body.membershipInfo) await checkText(body.membershipInfo, { context: "post", accountCreatedAt: user.createdAt, field: "membershipInfo" });
  if (body.activities?.length) await checkText(body.activities.join("\n"), { context: "post", accountCreatedAt: user.createdAt, field: "activities" });
  return db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; status: string; role: string | null }[]>`
      select id, name, status, app.club_role(id) as role from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.role !== "owner" && c.role !== "manager") throw forbidden("Only the owner and managers can edit the club.");
    if (body.logoId) await assertOwnMedia(tx, user.id, body.logoId, ["club_logo"]);
    if (body.coverId) await assertOwnMedia(tx, user.id, body.coverId, ["club_cover"]);
    const set: Record<string, unknown> = {};
    if (body.description !== undefined) set.description = body.description;
    if (body.logoId !== undefined) set.logo_id = body.logoId;
    if (body.coverId !== undefined) set.cover_id = body.coverId;
    if (body.schedule !== undefined) set.schedule = tx.json(body.schedule as never);
    if (body.contactEmail !== undefined) set.contact_email = body.contactEmail;
    if (body.contactPhone !== undefined) set.contact_phone = body.contactPhone || null;
    if (body.website !== undefined) set.website = body.website || null;
    if (body.venueName !== undefined) set.venue_name = body.venueName;
    if (body.membershipMode !== undefined) set.membership_mode = body.membershipMode;
    if (body.membershipInfo !== undefined) set.membership_info = body.membershipInfo;
    if (body.activities !== undefined) {
      // One entry per activity, case-insensitively.
      const seen = new Set<string>();
      set.activities = body.activities.filter((a) => !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));
    }
    if (body.venueAddress !== undefined) {
      if (c.role !== "owner") throw forbidden("Only the owner can change the official address.");
      set.venue_address = body.venueAddress;
    }
    if (!Object.keys(set).length) return { status: c.status };
    const [after] = await tx<{ status: string }[]>`update public.clubs set ${tx(set as Record<string, never>)} where id = ${c.id} returning status`;
    if (after.status === "under_review" && c.status === "verified") {
      // A new official address needs to be checked again before it is shown.
      await tx`update public.events set venue_status = 'pending' where club_id = ${c.id} and venue_status = 'official' and starts_at > now()`;
      const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
      for (const s of staff) await notify(tx, { userId: s.id, type: "club_status", actorId: user.id, entityType: "club", entityId: c.id, data: { name: c.name, slug: params.slug, status: "under_review", staff: true } });
    }
    return { status: after.status };
  });
});
