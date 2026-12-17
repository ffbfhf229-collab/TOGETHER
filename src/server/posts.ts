import "server-only";
import type postgres from "postgres";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { mediaUrl } from "./storage";
import type { Post, Interest } from "@/lib/types";
import { TEAM_POST_TYPES, type FeedKind, type Plan, type PostType, type QuestionCategory } from "@/lib/constants";

export type Viewer = { id: string; isMinor: boolean; age: number };
export const viewerOf = (u: SessionUser): Viewer => ({ id: u.id, isMinor: u.isMinor, age: u.age });

type Fragment = postgres.PendingQuery<postgres.Row[]>;

const TEAM_TYPES_SQL = TEAM_POST_TYPES as string[];

/**
 * Who may see a post (alias p, author member m). Mirrors the product's safety
 * rules:
 *   • removed posts and banned authors are hidden; blocks hide both ways
 *   • "friends" posts are only for friends, "only me" only for the author
 *   • adults never see posts by minors; minors don't see adults' team-search
 *     posts (those invite direct contact)
 *   • posts of private communities are for their members only; club posts
 *     only while the club is verified and active
 */
export function visiblePostFilter(tx: Tx, v: Viewer): Fragment {
  return tx`
    p.status <> 'removed'
    and m.status in ('active', 'suspended')
    and (
      p.author_id = ${v.id}
      or (
        p.visibility <> 'only_me'
        and (p.visibility = 'everyone' or exists (
              select 1 from public.friendships f
               where f.user_a = least(p.author_id, ${v.id}::uuid) and f.user_b = greatest(p.author_id, ${v.id}::uuid)))
        and not exists (select 1 from public.blocks b
                         where (b.blocker_id = ${v.id} and b.blocked_id = p.author_id)
                            or (b.blocker_id = p.author_id and b.blocked_id = ${v.id}))
        and (${v.isMinor}::boolean or not p.author_is_minor)
        and (not ${v.isMinor}::boolean or p.author_is_minor or p.type <> all(${TEAM_TYPES_SQL}::text[]))
        and (p.community_id is null or exists (
              select 1 from public.communities c
               where c.id = p.community_id and c.status = 'active'
                 and (c.visibility = 'public' or exists (select 1 from public.community_members cm
                       where cm.community_id = c.id and cm.user_id = ${v.id} and cm.status = 'active'))))
        and (p.club_id is null or exists (
              select 1 from public.clubs cl where cl.id = p.club_id and cl.status = 'verified' and cl.plan_active))
      )
    )`;
}

type PostRow = {
  question_category: QuestionCategory | null;
  accepted_comment_id: string | null;
  id: string;
  type: PostType;
  title: string | null;
  body: string;
  tags: string[];
  city: string | null;
  created_at: Date;
  status: Post["status"];
  visibility: Post["visibility"];
  promoted: boolean;
  author_id: string;
  author_is_minor: boolean;
  nickname: string;
  avatar_id: string | null;
  author_plan: Plan;
  author_role: "user" | "moderator" | "admin";
  cat_id: string | null;
  cat_name: string | null;
  cat_icon: string | null;
  cat_color: string | null;
  community_id: string | null;
  community_slug: string | null;
  community_name: string | null;
  club_id: string | null;
  club_slug: string | null;
  club_name: string | null;
  club_logo: string | null;
  like_count: number;
  comment_count: number;
  save_count: number;
  share_count: number;
  application_count: number;
  accepted_count: number;
  activity: string | null;
  spots: number | null;
  age_min: number | null;
  age_max: number | null;
  skill_level: string | null;
  schedule_text: string | null;
  event_at: Date | null;
  liked: boolean;
  saved: boolean;
  following: boolean;
  application: Post["viewer"]["application"];
  application_id: string | null;
  conversation_id: string | null;
  media: { id: string; kind: "image" | "video"; mime: string; width: number | null; height: number | null }[];
};

export async function selectPosts(
  tx: Tx,
  v: Viewer,
  opts: { where?: Fragment; orderBy?: Fragment; limit?: number; offset?: number; joinExtra?: Fragment },
): Promise<Post[]> {
  const rows = await tx<PostRow[]>`
    select p.id, p.type, p.title, p.body, p.tags, p.created_at, p.status, p.visibility, p.question_category, p.accepted_comment_id,
           case when p.author_id = ${v.id} or coalesce(ps.show_city, true) then p.city end as city,
           coalesce(p.promoted_until > now(), false) as promoted,
           p.author_id, p.author_is_minor, pr.nickname, pr.avatar_id, m.plan as author_plan, m.role as author_role,
           i.id as cat_id, i.name as cat_name, i.icon as cat_icon, i.color as cat_color,
           c.id as community_id, c.slug as community_slug, c.name as community_name,
           cl.id as club_id, cl.slug as club_slug, cl.name as club_name, cl.logo_id as club_logo,
           p.like_count, p.comment_count, p.save_count, p.share_count, p.application_count, p.accepted_count,
           p.activity, p.spots, p.age_min, p.age_max, p.skill_level, p.schedule_text, p.event_at,
           exists (select 1 from public.likes l where l.post_id = p.id and l.user_id = ${v.id}) as liked,
           exists (select 1 from public.saved_posts s where s.post_id = p.id and s.user_id = ${v.id}) as saved,
           exists (select 1 from public.follows f where f.follower_id = ${v.id} and f.followee_id = p.author_id) as following,
           (select a.status from public.post_applications a where a.post_id = p.id and a.applicant_id = ${v.id}) as application,
           (select a.id from public.post_applications a where a.post_id = p.id and a.applicant_id = ${v.id}) as application_id,
           case when p.author_id = ${v.id}
                  or exists (select 1 from public.conversation_members cmm where cmm.conversation_id = p.conversation_id and cmm.user_id = ${v.id})
                then p.conversation_id end as conversation_id,
           coalesce((select json_agg(json_build_object('id', md.id, 'kind', md.kind, 'mime', md.mime, 'width', md.width, 'height', md.height) order by pm.position)
                       from public.post_media pm join public.media md on md.id = pm.media_id
                      where pm.post_id = p.id), '[]'::json) as media
      from public.posts p
      join public.members m on m.id = p.author_id
      join public.profiles pr on pr.user_id = p.author_id
      left join public.user_privacy_settings ps on ps.user_id = p.author_id
      left join public.interests i on i.id = p.category_id
      left join public.communities c on c.id = p.community_id
      left join public.clubs cl on cl.id = p.club_id
      ${opts.joinExtra ?? tx``}
     where ${visiblePostFilter(tx, v)}
       ${opts.where ? tx`and ${opts.where}` : tx``}
     order by ${opts.orderBy ?? tx`p.created_at desc`}
     limit ${opts.limit ?? 20} offset ${opts.offset ?? 0}`;
  return rows.map((r) => toPost(r, v));
}

function toPost(r: PostRow, v: Viewer): Post {
  const isTeam = TEAM_POST_TYPES.includes(r.type);
  const isAuthor = r.author_id === v.id;
  const category: Interest | null = r.cat_id ? { id: r.cat_id, name: r.cat_name!, icon: r.cat_icon!, color: r.cat_color! } : null;
  const ageOk = (r.age_min == null || v.age >= r.age_min) && (r.age_max == null || v.age <= r.age_max);
  const full = r.spots != null && r.accepted_count >= r.spots;
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    tags: r.tags,
    city: r.city,
    createdAt: r.created_at.toISOString(),
    status: r.status,
    visibility: r.visibility,
    promoted: r.promoted,
    author: { id: r.author_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.author_plan, role: r.author_role },
    category,
    community: r.community_id ? { id: r.community_id, slug: r.community_slug!, name: r.community_name! } : null,
    club: r.club_id ? { id: r.club_id, slug: r.club_slug!, name: r.club_name!, logoUrl: mediaUrl(r.club_logo) } : null,
    media: r.media.map((m) => ({ ...m, url: mediaUrl(m.id)! })),
    counts: {
      likes: r.like_count,
      comments: r.comment_count,
      saves: r.save_count,
      shares: r.share_count,
      applications: r.application_count,
      accepted: r.accepted_count,
    },
    team: isTeam
      ? {
          activity: r.activity,
          spots: r.spots,
          ageMin: r.age_min,
          ageMax: r.age_max,
          skillLevel: r.skill_level,
          scheduleText: r.schedule_text,
          eventAt: r.event_at?.toISOString() ?? null,
        }
      : null,
    viewer: {
      isAuthor,
      liked: r.liked,
      saved: r.saved,
      followingAuthor: r.following,
      application: r.application,
      applicationId: r.application_id,
      canApply: isTeam && !isAuthor && r.status === "active" && (!r.application || r.application === "withdrawn") && ageOk && !full && r.author_is_minor === v.isMinor,
    },
    conversationId: r.conversation_id,
    question: r.type === "question" ? { category: r.question_category ?? "other", acceptedCommentId: r.accepted_comment_id } : null,
  };
}

/** Only posts that contain a video (Videos tab). */
/** Narrows a feed query (alias p) to one kind of content. */
export function kindFilter(tx: Tx, kind: FeedKind = "all"): Fragment {
  switch (kind) {
    case "video":
      return tx`and exists (select 1 from public.post_media vpm join public.media vmd on vmd.id = vpm.media_id where vpm.post_id = p.id and vmd.kind = 'video')`;
    case "photo":
      return tx`and exists (select 1 from public.post_media vpm join public.media vmd on vmd.id = vpm.media_id where vpm.post_id = p.id and vmd.kind = 'image')`;
    case "team":
      return tx`and p.type = any(${TEAM_POST_TYPES}::text[])`;
    case "question":
      return tx`and p.type = 'question'`;
    case "announcement":
      return tx`and p.type in ('club_announcement', 'community_announcement')`;
    default:
      return tx``;
  }
}

/** "Following": friends, people you follow, your clubs and communities — newest first. */
export async function followingFeed(tx: Tx, v: Viewer, opts: { offset: number; limit: number; before: Date; kind?: FeedKind }) {
  return selectPosts(tx, v, {
    where: tx`p.created_at <= ${opts.before}
              and p.author_id <> ${v.id}
              and not exists (select 1 from public.hidden_posts h where h.user_id = ${v.id} and h.post_id = p.id)
              and (
                exists (select 1 from public.follows f where f.follower_id = ${v.id} and f.followee_id = p.author_id)
                or exists (select 1 from public.friendships fr where fr.user_a = least(p.author_id, ${v.id}::uuid) and fr.user_b = greatest(p.author_id, ${v.id}::uuid))
                or (p.club_id is not null and exists (select 1 from public.club_members x where x.club_id = p.club_id and x.user_id = ${v.id} and x.status = 'active'))
                or (p.community_id is not null and exists (select 1 from public.community_members y where y.community_id = p.community_id and y.user_id = ${v.id} and y.status = 'active'))
              )
              ${kindFilter(tx, opts.kind)}`,
    orderBy: tx`p.created_at desc`,
    limit: opts.limit,
    offset: opts.offset,
  });
}

export async function getPost(tx: Tx, v: Viewer, id: string): Promise<Post | null> {
  const [post] = await selectPosts(tx, v, { where: tx`p.id = ${id}`, limit: 1 });
  return post ?? null;
}

/** Posts published in the last 7 days that count towards the weekly limit. */
export async function postsThisWeek(tx: Tx, userId: string) {
  const [row] = await tx<{ n: number; oldest: Date | null }[]>`
    select count(*)::int as n, min(created_at) as oldest from public.posts
     where author_id = ${userId} and created_at > now() - interval '7 days' and type <> 'club_announcement'`;
  return row;
}
