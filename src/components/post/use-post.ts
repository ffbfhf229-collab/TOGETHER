"use client";

import { useRef, useState } from "react";
import { playSound } from "@/lib/sound";
import { api } from "@/lib/client";
import { useToast } from "../ui/toast";
import type { Post } from "@/lib/types";

/** Local state and actions for one post, with optimistic updates. */
export function usePost(initial: Post, onGone?: (id: string) => void) {
  const [post, setPost] = useState(initial);
  const toast = useToast();
  const busy = useRef<Record<string, boolean>>({});
  const guard = async (key: string, fn: () => Promise<void>) => {
    if (busy.current[key]) return;
    busy.current[key] = true;
    try {
      await fn();
    } finally {
      busy.current[key] = false;
    }
  };

  const toggleLike = () =>
    guard("like", async () => {
      const liked = !post.viewer.liked;
      const shift = (p: Post, on: boolean): Post => ({ ...p, viewer: { ...p.viewer, liked: on }, counts: { ...p.counts, likes: Math.max(0, p.counts.likes + (on ? 1 : -1)) } });
      setPost((p) => shift(p, liked));
      try {
        const r = await api<{ liked: boolean; likes: number }>(`/api/posts/${post.id}/like`, { method: liked ? "POST" : "DELETE" });
        if (r.liked) playSound("interaction");
        setPost((p) => ({ ...p, viewer: { ...p.viewer, liked: r.liked }, counts: { ...p.counts, likes: r.likes } }));
      } catch (e) {
        setPost((p) => shift(p, !liked));
        toast.error(e);
      }
    });

  const toggleSave = () =>
    guard("save", async () => {
      const saved = !post.viewer.saved;
      setPost((p) => ({ ...p, viewer: { ...p.viewer, saved }, counts: { ...p.counts, saves: Math.max(0, p.counts.saves + (saved ? 1 : -1)) } }));
      try {
        await api(`/api/posts/${post.id}/save`, { method: saved ? "POST" : "DELETE" });
        if (saved) toast.success("Saved to your profile");
      } catch (e) {
        setPost((p) => ({ ...p, viewer: { ...p.viewer, saved: !saved }, counts: { ...p.counts, saves: Math.max(0, p.counts.saves + (saved ? -1 : 1)) } }));
        toast.error(e);
      }
    });

  const toggleFollow = () =>
    guard("follow", async () => {
      const following = !post.viewer.followingAuthor;
      setPost((p) => ({ ...p, viewer: { ...p.viewer, followingAuthor: following } }));
      try {
        await api(`/api/members/${post.author.id}/follow`, { method: following ? "POST" : "DELETE" });
      } catch (e) {
        setPost((p) => ({ ...p, viewer: { ...p.viewer, followingAuthor: !following } }));
        toast.error(e);
      }
    });

  const hide = () =>
    guard("hide", async () => {
      try {
        await api(`/api/posts/${post.id}/hide`, { method: "POST" });
        toast.info("Post hidden.");
        onGone?.(post.id);
      } catch (e) {
        toast.error(e);
      }
    });
  const feedback = (kind: "not_interested" | "less_from_author" | "more_like_this" | "hide_category") =>
    guard(kind, async () => {
      try {
        await api(`/api/posts/${post.id}/feedback`, { body: { kind } });
        const topic = post.category?.name ?? "this topic";
        toast.info(
          kind === "more_like_this" ? `Got it. You'll see more posts like this${post.category ? ` about ${topic}` : ""}.`
          : kind === "hide_category" ? `You won't see ${topic} posts in For you. You can undo this in Settings › Privacy.`
          : kind === "not_interested" ? "Got it. You'll see fewer posts like this."
          : `You'll see less from ${post.author.nickname} in For you.`,
        );
        if (kind !== "more_like_this") onGone?.(post.id);
      } catch (e) {
        toast.error(e);
      }
    });

  const remove = async () => {
    await api(`/api/posts/${post.id}`, { method: "DELETE" });
    toast.success("Post deleted");
    onGone?.(post.id);
  };

  const update = async (patch: { status?: "active" | "closed"; visibility?: Post["visibility"] }) => {
    await api(`/api/posts/${post.id}`, { method: "PATCH", body: patch });
    setPost((p) => ({ ...p, ...patch }));
  };

  return { post, setPost, toggleLike, toggleSave, toggleFollow, hide, feedback, remove, update };
}

export type PostCtl = ReturnType<typeof usePost>;
