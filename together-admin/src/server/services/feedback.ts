import "server-only";
import { z } from "zod";
import { dropTotal, json, sql, tx } from "../db";
import { audit } from "../audit";
import { conflict, notFound, zReason } from "../http";
import { FEEDBACK_CATEGORY_KEYS, FEEDBACK_STATUSES, type FeedbackStatus } from "../../../../src/lib/feedback";

/**
 * Feedback Management. Members see their own submissions with the status and
 * the team's public replies; notes, moderation and history entries marked
 * internal stay here. Marking something useful is a deliberate, recorded
 * decision: it is what feedback quests count, so nothing is rewarded
 * automatically for submitting.
 */
type Actor = { adminId: string; ip: string };
const PAGE = 25;
const STATUS_KEYS = Object.keys(FEEDBACK_STATUSES) as [FeedbackStatus, ...FeedbackStatus[]];
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const feedbackQuery = z.object({
  q: z.string().trim().max(120).default(""),
  status: z.enum(["all", "open", ...STATUS_KEYS]).default("open"),
  category: z.enum(["all", ...FEEDBACK_CATEGORY_KEYS]).default("all"),
  view: z.enum(["visible", "useful", "moderated", "all"]).default("visible"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export async function listFeedback(query: z.infer<typeof feedbackQuery>) {
  const s = sql();
  const like = `%${likeEscape(query.q)}%`;
  const [rows, counts] = await Promise.all([
    s<{ id: string; category: string; title: string | null; excerpt: string; status: FeedbackStatus; useful: boolean; moderated: boolean; has_screenshot: boolean; replies: number; username: string | null; created_at: Date; updated_at: Date; total: number }[]>`
      select f.id, f.category, f.title, left(f.description, 180) as excerpt, f.status, f.useful_at is not null as useful, f.moderated_at is not null as moderated,
             exists (select 1 from public.feedback_screenshots x where x.feedback_id = f.id) as has_screenshot,
             (select count(*)::int from public.feedback_events e where e.feedback_id = f.id and e.kind = 'reply') as replies,
             p.nickname as username, f.created_at, f.updated_at, count(*) over ()::int as total
      from public.feedback_submissions f left join public.profiles p on p.user_id = f.user_id
      where (${query.status} = 'all' or (${query.status} = 'open' and f.status in ('received', 'under_review', 'planned', 'in_progress')) or f.status = ${query.status})
        and (${query.category} = 'all' or f.category = ${query.category})
        and case ${query.view} when 'visible' then f.moderated_at is null when 'useful' then f.useful_at is not null
                               when 'moderated' then f.moderated_at is not null else true end
        and (${query.q} = '' or f.title ilike ${like} or f.description ilike ${like} or p.nickname ilike ${like} or f.id::text = ${query.q.toLowerCase()})
      order by case when f.status = 'received' then 0 else 1 end, f.created_at desc, f.id
      limit ${PAGE} offset ${(query.page - 1) * PAGE}`,
    s<{ status: FeedbackStatus; n: number }[]>`select status, count(*)::int as n from public.feedback_submissions where moderated_at is null group by status`,
  ]);
  const [extra] = await s<{ useful: number; moderated: number; week: number }[]>`
    select count(*) filter (where useful_at is not null)::int as useful, count(*) filter (where moderated_at is not null)::int as moderated,
           count(*) filter (where created_at > now() - interval '7 days')::int as week
    from public.feedback_submissions`;
  return { items: dropTotal(rows), total: rows[0]?.total ?? 0, page: query.page, pageSize: PAGE, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])), extra };
}

export async function feedbackDetail(id: string) {
  const s = sql();
  const [f] = await s<{
    id: string; user_id: string | null; username: string | null; display_name: string | null; member_status: string | null; plan: string | null;
    category: string; title: string | null; description: string; page: string; user_agent: string; status: FeedbackStatus;
    useful_at: Date | null; moderated_at: Date | null; moderation_note: string | null; created_at: Date; updated_at: Date;
    screenshot: { width: number; height: number; size: number } | null; member_total: number; member_useful: number;
  }[]>`
    select f.id, f.user_id, p.nickname as username, p.display_name, u.status as member_status, u.plan, f.category, f.title, f.description, f.page, f.user_agent,
           f.status, f.useful_at, f.moderated_at, f.moderation_note, f.created_at, f.updated_at,
           (select json_build_object('width', x.width, 'height', x.height, 'size', x.size_bytes) from public.feedback_screenshots x where x.feedback_id = f.id) as screenshot,
           (select count(*)::int from public.feedback_submissions o where o.user_id = f.user_id) as member_total,
           (select count(*)::int from public.feedback_submissions o where o.user_id = f.user_id and o.useful_at is not null) as member_useful
    from public.feedback_submissions f
    left join public.users u on u.id = f.user_id left join public.profiles p on p.user_id = f.user_id
    where f.id = ${id}`;
  if (!f) throw notFound("Feedback not found.");
  const events = await s`select id::text as id, kind, from_status, to_status, message, internal, created_at from public.feedback_events where feedback_id = ${id} order by id`;
  return { ...f, events };
}

export async function feedbackScreenshot(id: string) {
  const [x] = await sql()<{ mime: string; data: Buffer }[]>`select mime, data from public.feedback_screenshots where feedback_id = ${id}`;
  if (!x) throw notFound("No screenshot.");
  return x;
}

const zMessage = z.string().trim().max(2000, "At most 2,000 characters.");

export const feedbackAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), status: z.enum(STATUS_KEYS), expected: z.enum(STATUS_KEYS), message: zMessage.default("") }).strict(),
  z.object({ action: z.literal("reply"), message: zMessage.min(2, "Write an answer.") }).strict(),
  z.object({ action: z.literal("note"), message: zMessage.min(2, "Write a note.") }).strict(),
  z.object({ action: z.literal("useful"), useful: z.boolean(), reason: zReason }).strict(),
  z.object({ action: z.literal("moderate"), reason: zReason }).strict(),
  z.object({ action: z.literal("restore"), reason: zReason }).strict(),
]);

export async function actOnFeedback(id: string, body: z.infer<typeof feedbackAction>, actor: Actor) {
  return tx(async (t) => {
    const [f] = await t<{ id: string; user_id: string | null; title: string | null; status: FeedbackStatus; useful_at: Date | null; moderated_at: Date | null }[]>`
      select id, user_id, title, status, useful_at, moderated_at from public.feedback_submissions where id = ${id} for update`;
    if (!f) throw notFound("Feedback not found.");
    const notify = async (data: Record<string, unknown>) => {
      if (f.user_id && !f.moderated_at) {
        await t`insert into public.notifications (user_id, type, entity_type, entity_id, data)
                values (${f.user_id}, 'feedback_update', 'feedback', ${f.id}, ${json({ status: f.status, title: f.title ?? undefined, ...data })})`;
      }
    };
    switch (body.action) {
      case "status": {
        if (f.status !== body.expected) throw conflict("The status changed in the meantime. Refresh and try again.");
        if (body.status === f.status) throw conflict("It already has this status.");
        await t`update public.feedback_submissions set status = ${body.status} where id = ${id}`;
        await t`insert into public.feedback_events (feedback_id, kind, from_status, to_status, message) values (${id}, 'status', ${f.status}, ${body.status}, ${body.message})`;
        await notify({ status: body.status });
        await audit(t, { ...actor, action: "feedback.status", targetType: "feedback", targetId: id, metadata: { from: f.status, to: body.status, answered: !!body.message } });
        break;
      }
      case "reply":
        await t`insert into public.feedback_events (feedback_id, kind, message) values (${id}, 'reply', ${body.message})`;
        await t`update public.feedback_submissions set updated_at = now() where id = ${id}`;
        await notify({ reply: true });
        await audit(t, { ...actor, action: "feedback.reply", targetType: "feedback", targetId: id, metadata: { length: body.message.length } });
        break;
      case "note":
        await t`insert into public.feedback_events (feedback_id, kind, message, internal) values (${id}, 'note', ${body.message}, true)`;
        await audit(t, { ...actor, action: "feedback.note", targetType: "feedback", targetId: id });
        break;
      case "useful": {
        if (body.useful === !!f.useful_at) throw conflict(body.useful ? "It is already marked as useful." : "It isn't marked as useful.");
        if (body.useful && f.moderated_at) throw conflict("Hidden feedback can't be marked as useful.");
        await t`update public.feedback_submissions set useful_at = ${body.useful ? t`now()` : null} where id = ${id}`;
        // The member sees the "useful" mark; taking it back is recorded only for the team.
        await t`insert into public.feedback_events (feedback_id, kind, message, internal) values (${id}, 'useful', ${body.useful ? "" : "Mark removed: " + body.reason}, ${!body.useful})`;
        await audit(t, { ...actor, action: body.useful ? "feedback.marked_useful" : "feedback.unmarked_useful", targetType: "feedback", targetId: id, reason: body.reason });
        break;
      }
      case "moderate":
        if (f.moderated_at) throw conflict("It is already hidden.");
        await t`update public.feedback_submissions set moderated_at = now(), moderation_note = ${body.reason}, useful_at = null where id = ${id}`;
        await t`insert into public.feedback_events (feedback_id, kind, message, internal) values (${id}, 'moderated', ${body.reason}, true)`;
        await audit(t, { ...actor, action: "feedback.moderated", targetType: "feedback", targetId: id, reason: body.reason, metadata: { wasUseful: !!f.useful_at } });
        break;
      case "restore":
        if (!f.moderated_at) throw conflict("It isn't hidden.");
        await t`update public.feedback_submissions set moderated_at = null, moderation_note = null where id = ${id}`;
        await t`insert into public.feedback_events (feedback_id, kind, message, internal) values (${id}, 'restored', ${body.reason}, true)`;
        await audit(t, { ...actor, action: "feedback.restored", targetType: "feedback", targetId: id, reason: body.reason });
        break;
    }
    return { ok: true };
  });
}
