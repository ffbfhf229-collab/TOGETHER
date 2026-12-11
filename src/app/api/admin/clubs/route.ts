import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";

export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const status = query.get("status") ?? "queue";
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const rows = await db((tx) => tx<{
    id: string; slug: string; name: string; city: string; country_code: string; status: string; plan_active: boolean; created_at: Date;
    logo_id: string | null; organization_name: string; owner_nickname: string | null; v_status: string | null; v_created: Date | null; member_count: number;
  }[]>`
    select c.id, c.slug, c.name, c.city, c.country_code, c.status, c.plan_active, c.created_at, c.logo_id, c.organization_name, c.member_count,
           op.nickname as owner_nickname, v.status as v_status, v.created_at as v_created
      from public.clubs c
      left join public.profiles op on op.user_id = c.owner_id
      left join lateral (select status, created_at from public.club_verifications where club_id = c.id order by created_at desc limit 1) v on true
     where ${status === "queue" ? tx`c.status in ('pending', 'under_review', 'needs_info')` : status === "all" ? tx`true` : tx`c.status = ${status}`}
       and (${q} = '' or c.name ilike ${like} or c.organization_name ilike ${like} or c.city ilike ${like})
     order by ${status === "queue" ? tx`coalesce(v.created_at, c.created_at) asc` : tx`c.created_at desc`}
     limit 100`);
  return {
    items: rows.map((r) => ({
      id: r.id, slug: r.slug, name: r.name, city: r.city, countryCode: r.country_code, status: r.status, planActive: r.plan_active,
      createdAt: r.created_at.toISOString(), logoUrl: mediaUrl(r.logo_id), organizationName: r.organization_name, memberCount: r.member_count,
      owner: r.owner_nickname, verificationStatus: r.v_status, submittedAt: r.v_created?.toISOString() ?? null,
    })),
  };
});
