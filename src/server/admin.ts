import "server-only";
import type { Tx } from "./db";
import { mediaUrl } from "./storage";

export async function staffIds(tx: Tx): Promise<string[]> {
  const rows = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
  return rows.map((r) => r.id);
}

export type TargetPreview = { label: string; text: string; url: string | null; userId: string | null; status: string | null; mediaUrl: string | null };

/** A short, staff-only look at what a report points to. */
export async function targetPreview(tx: Tx, type: string, id: string): Promise<TargetPreview | null> {
  switch (type) {
    case "post": {
      const [p] = await tx<{ title: string | null; body: string; author_id: string; status: string; media_id: string | null }[]>`
        select p.title, p.body, p.author_id, p.status,
               (select pm.media_id from public.post_media pm where pm.post_id = p.id order by pm.position limit 1) as media_id
          from public.posts p where p.id = ${id}`;
      return p ? { label: p.title ?? "Post", text: p.body.slice(0, 400), url: `/post/${id}`, userId: p.author_id, status: p.status, mediaUrl: mediaUrl(p.media_id) } : null;
    }
    case "comment": {
      const [c] = await tx<{ body: string; author_id: string; status: string; post_id: string }[]>`select body, author_id, status, post_id from public.comments where id = ${id}`;
      return c ? { label: "Comment", text: c.body.slice(0, 400), url: `/post/${c.post_id}`, userId: c.author_id, status: c.status, mediaUrl: null } : null;
    }
    case "message": {
      const [m] = await tx<{ body: string; sender_id: string | null; status: string; media_id: string | null; kind: string }[]>`
        select body, sender_id, status, media_id, kind from public.messages where id = ${id}`;
      if (!m) return null;
      // Earlier versions matter: a reported message may have been edited or deleted since.
      const history = await tx<{ previous_body: string; reason: string }[]>`
        select previous_body, reason from public.message_edits where message_id = ${id} order by created_at desc limit 3`;
      const text = [
        m.body ? m.body.slice(0, 400) : m.status === "visible" ? "" : "(deleted)",
        ...history.map((h) => `${h.reason === "delete" ? "Before the sender deleted it" : "Before an edit"}: ${h.previous_body.slice(0, 400)}`),
      ].filter(Boolean).join("\n\n");
      return { label: `Message (${m.kind})${history.length ? ", edited" : ""}`, text, url: null, userId: m.sender_id, status: m.status, mediaUrl: mediaUrl(m.media_id) };
    }
    case "user": {
      const [u] = await tx<{ nickname: string; bio: string; status: string }[]>`
        select pr.nickname, pr.bio, m.status from public.profiles pr join public.members m on m.id = pr.user_id where pr.user_id = ${id}`;
      return u ? { label: `@${u.nickname}`, text: u.bio.slice(0, 400), url: `/u/${u.nickname}`, userId: id, status: u.status, mediaUrl: null } : null;
    }
    case "club": {
      const [c] = await tx<{ name: string; slug: string; description: string; owner_id: string | null; status: string }[]>`
        select name, slug, description, owner_id, status from public.clubs where id = ${id}`;
      return c ? { label: c.name, text: c.description.slice(0, 400), url: `/clubs/${c.slug}`, userId: c.owner_id, status: c.status, mediaUrl: null } : null;
    }
    case "community": {
      const [c] = await tx<{ name: string; slug: string; description: string; owner_id: string | null; status: string }[]>`
        select name, slug, description, owner_id, status from public.communities where id = ${id}`;
      return c ? { label: c.name, text: c.description.slice(0, 400), url: `/communities/${c.slug}`, userId: c.owner_id, status: c.status, mediaUrl: null } : null;
    }
    case "event": {
      const [e] = await tx<{ title: string; description: string; creator_id: string | null; status: string }[]>`
        select title, description, creator_id, status from public.events where id = ${id}`;
      return e ? { label: e.title, text: e.description.slice(0, 400), url: `/events/${id}`, userId: e.creator_id, status: e.status, mediaUrl: null } : null;
    }
    default:
      return null;
  }
}

/** Hides reported content. Returns the affected member, if any. */
export async function removeTarget(tx: Tx, type: string, id: string, reason: string): Promise<string | null> {
  switch (type) {
    case "post": {
      const [r] = await tx<{ author_id: string }[]>`update public.posts set status = 'removed', status_reason = ${reason} where id = ${id} returning author_id`;
      return r?.author_id ?? null;
    }
    case "comment": {
      const [r] = await tx<{ author_id: string }[]>`update public.comments set status = 'removed' where id = ${id} returning author_id`;
      return r?.author_id ?? null;
    }
    case "message": {
      const [r] = await tx<{ sender_id: string | null }[]>`update public.messages set status = 'removed' where id = ${id} returning sender_id`;
      return r?.sender_id ?? null;
    }
    case "event": {
      const [r] = await tx<{ creator_id: string | null }[]>`update public.events set status = 'removed' where id = ${id} returning creator_id`;
      return r?.creator_id ?? null;
    }
    case "community": {
      const [r] = await tx<{ owner_id: string | null }[]>`update public.communities set status = 'suspended', status_reason = ${reason} where id = ${id} returning owner_id`;
      return r?.owner_id ?? null;
    }
    case "club": {
      const [r] = await tx<{ owner_id: string | null }[]>`update public.clubs set status = 'suspended', status_reason = ${reason} where id = ${id} returning owner_id`;
      return r?.owner_id ?? null;
    }
    default:
      return null;
  }
}
