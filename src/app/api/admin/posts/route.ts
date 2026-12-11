import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";

export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const status = query.get("status");
  const author = query.get("author");
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  const rows = await db((tx) => tx<{
    id: string; type: string; title: string | null; body: string; status: string; status_reason: string | null; visibility: string;
    created_at: Date; like_count: number; comment_count: number; author_id: string; nickname: string; author_is_minor: boolean; reports: number; media_id: string | null;
  }[]>`
    select p.id, p.type, p.title, p.body, p.status, p.status_reason, p.visibility, p.created_at, p.like_count, p.comment_count,
           p.author_id, pr.nickname, p.author_is_minor,
           (select count(*)::int from public.reports r where r.target_type = 'post' and r.target_id = p.id) as reports,
           (select pm.media_id from public.post_media pm where pm.post_id = p.id order by pm.position limit 1) as media_id
      from public.posts p join public.profiles pr on pr.user_id = p.author_id
     where (${q} = '' or p.title ilike ${like} or p.body ilike ${like} or pr.nickname ilike ${like})
       and (${status}::text is null or p.status = ${status}::text)
       and (${author}::text is null or pr.nickname = ${author}::text)
     order by p.created_at desc
     limit 41 offset ${offset}`);
  return {
    items: rows.slice(0, 40).map((r) => ({
      id: r.id, type: r.type, title: r.title, body: r.body.slice(0, 300), status: r.status, statusReason: r.status_reason, visibility: r.visibility,
      createdAt: r.created_at.toISOString(), likes: r.like_count, comments: r.comment_count, reports: r.reports, authorIsMinor: r.author_is_minor,
      author: { id: r.author_id, nickname: r.nickname }, thumbUrl: mediaUrl(r.media_id),
    })),
    nextOffset: rows.length > 40 ? offset + 40 : null,
  };
});
