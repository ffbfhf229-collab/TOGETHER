"use client";

import Link from "next/link";
import useSWR from "swr";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { QUESTION_CATEGORIES } from "@/lib/constants";
import { timeAgo } from "@/lib/format";
import type { Post } from "@/lib/types";
import { Avatar, SectionTitle } from "./ui/core";

/** One question in a list: what's asked, about what, by whom, and how far the answers got. */
export function QuestionRow({ post }: { post: Post }) {
  const solved = !!post.question?.acceptedCommentId;
  const answers = post.counts.comments;
  return (
    <Link href={`/post/${post.id}`} className="press group flex gap-4 py-4">
      <span className={solved ? "mt-0.5 grid size-11 shrink-0 place-items-center rounded-2xl bg-success-soft text-success" : "mt-0.5 grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-2 text-fg-2"}>
        {solved ? <CheckCircle2 className="size-5" /> : <span className="text-callout font-bold tabular">{answers}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold leading-snug transition-colors group-hover:text-accent">{post.title}</span>
        {post.body && <span className="mt-0.5 line-clamp-2 block text-callout text-fg-2">{post.body}</span>}
        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-3">
          <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">{QUESTION_CATEGORIES[post.question?.category ?? "other"]}</span>
          <span className="inline-flex items-center gap-1.5"><Avatar src={post.author.avatarUrl} name={post.author.nickname} size={18} />{post.author.nickname}</span>
          <span>{timeAgo(post.createdAt)}</span>
          <span className="inline-flex items-center gap-1"><MessageCircle className="size-3.5" />{answers === 1 ? "1 answer" : `${answers} answers`}</span>
          {solved && <span className="font-semibold text-success">Solved</span>}
        </span>
      </span>
    </Link>
  );
}

/** Questions that read alike. Shown next to each other, never merged. */
export function SimilarQuestions({ postId, title }: { postId?: string; title?: string }) {
  const key = postId ? `/api/questions/similar?postId=${postId}` : title && title.trim().length >= 5 ? `/api/questions/similar?title=${encodeURIComponent(title.trim())}` : null;
  const { data } = useSWR<{ items: Post[] }>(key, { keepPreviousData: true });
  if (!key || !data?.items.length) return null;
  return (
    <section aria-label="Similar questions">
      <SectionTitle>{postId ? "Similar questions" : "Already asked?"}</SectionTitle>
      <div className="divide-y divide-line">{data.items.map((p) => <QuestionRow key={p.id} post={p} />)}</div>
    </section>
  );
}
