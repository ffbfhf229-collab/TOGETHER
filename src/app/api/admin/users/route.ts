import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";

export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const status = query.get("status");
  const role = query.get("role");
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  const rows = await db((tx) => tx<{
    id: string; email: string; nickname: string | null; avatar_id: string | null; role: string; status: string; plan: string;
    age: number; is_minor: boolean; age_verified: boolean; email_verified: boolean; created_at: Date; last_active_at: Date; reports: number; suspended_until: Date | null;
  }[]>`
    select u.id, u.email, pr.nickname, pr.avatar_id, u.role, u.status, u.plan, m.age, m.is_minor, u.age_verified,
           u.email_verified_at is not null as email_verified, u.created_at, u.last_active_at, u.suspended_until,
           (select count(*)::int from public.reports r where r.target_user_id = u.id and r.status in ('open', 'reviewing')) as reports
      from public.users u
      join public.members m on m.id = u.id
      left join public.profiles pr on pr.user_id = u.id
     where u.deleted_at is null
       and (${q} = '' or u.email ilike ${like} or pr.nickname ilike ${like} or u.id::text = ${q})
       and (${status}::text is null or u.status = ${status}::text)
       and (${role}::text is null or u.role = ${role}::text)
     order by u.created_at desc
     limit 51 offset ${offset}`);
  return {
    items: rows.slice(0, 50).map((r) => ({
      id: r.id, email: r.email, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), role: r.role, status: r.status, plan: r.plan,
      age: r.age, isMinor: r.is_minor, ageVerified: r.age_verified, emailVerified: r.email_verified, openReports: r.reports,
      createdAt: r.created_at.toISOString(), lastActiveAt: r.last_active_at.toISOString(), suspendedUntil: r.suspended_until?.toISOString() ?? null,
    })),
    nextOffset: rows.length > 50 ? offset + 50 : null,
  };
});
