"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Check, Lock, MessageCircle, Rocket, Unlock, X, FileQuestion } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { PostCardView } from "@/components/post/post-card";
import { SimilarQuestions } from "@/components/questions";
import { Comments } from "@/components/post/comments";
import { usePost, type PostCtl } from "@/components/post/use-post";
import { PromoteDialog } from "@/components/post/promote";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, ErrorState, Notice, PlanBadge, SectionTitle, Select, Skeleton } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { timeAgo, dateTime } from "@/lib/format";
import type { Application, Post } from "@/lib/types";

export function PostView({ id, promotion, sessionId }: { id: string; promotion: string | null; sessionId: string | null }) {
  const { data, error, isLoading, mutate } = useSWR<{ post: Post }>(`/api/posts/${id}`);
  const toast = useToast();
  const synced = useRef(false);
  const [notice, setNotice] = useState<string | null>(promotion === "canceled" ? "Payment canceled. Your post was not promoted." : null);

  useEffect(() => {
    if (promotion !== "success" || synced.current) return;
    synced.current = true;
    api("/api/billing/sync", { body: { sessionId: sessionId ?? undefined } })
      .then(() => {
        setNotice("Payment received. Your post is now promoted.");
        return mutate();
      })
      .catch((e) => toast.error(e));
  }, [promotion, sessionId, mutate, toast]);

  return (
    <>
      <PageHeader width="sm" title="Post" back />
      <PageBody width="sm">
        {notice && <Notice tone={promotion === "success" ? "success" : "warning"} className="mb-4">{notice}</Notice>}
        {isLoading ? (
          <Card className="space-y-3"><Skeleton className="h-10 w-48" /><Skeleton className="h-6 w-full" /><Skeleton className="h-64 w-full" /></Card>
        ) : error ? (
          error instanceof ApiError && (error.status === 404 || error.status === 403) ? (
            <Empty icon={<FileQuestion />} title="Post not available" text="It may have been deleted, or it isn't visible to you." action={<ButtonLink href="/home">Back to feed</ButtonLink>} />
          ) : (
            <ErrorState error={error} retry={() => mutate()} />
          )
        ) : data ? (
          <PostDetail key={data.post.id} initial={data.post} />
        ) : null}
      </PageBody>
    </>
  );
}

function PostDetail({ initial }: { initial: Post }) {
  const router = useRouter();
  const ctl = usePost(initial, () => router.replace("/home"));
  const { post, setPost } = ctl;
  return (
    <div className="space-y-6">
      <div className="post-stack"><PostCardView ctl={ctl} detail /></div>
      {post.viewer.isAuthor && <AuthorTools ctl={ctl} />}
      {post.viewer.isAuthor && post.team && <Applications ctl={ctl} />}
      <section>
        <SectionTitle>{post.type === "question" ? "Answers" : "Comments"} · {post.counts.comments}</SectionTitle>
        <Card>
          <Comments post={post} onCount={(d) => setPost((p) => ({ ...p, counts: { ...p.counts, comments: Math.max(0, p.counts.comments + d) } }))} />
        </Card>
      </section>
      {post.type === "question" && <SimilarQuestions postId={post.id} />}
    </div>
  );
}

function AuthorTools({ ctl }: { ctl: PostCtl }) {
  const { post } = ctl;
  const toast = useToast();
  const [promote, setPromote] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (patch: Parameters<PostCtl["update"]>[0], msg: string) => {
    setBusy(true);
    try {
      await ctl.update(patch);
      toast.success(msg);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <SectionTitle>Your post</SectionTitle>
      <Card className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Who can see it" value={post.visibility} disabled={busy} onChange={(e) => run({ visibility: e.target.value as Post["visibility"] }, "Visibility updated")}>
            <option value="everyone">Everyone</option>
            <option value="friends">Friends only</option>
            <option value="only_me">Only me</option>
          </Select>
          {post.team && (
            <div className="flex flex-col justify-end">
              {post.status === "active" ? (
                <Button variant="secondary" loading={busy} onClick={() => run({ status: "closed" }, "Applications closed")}><Lock className="size-4" /> Close applications</Button>
              ) : (
                <Button variant="secondary" loading={busy} onClick={() => run({ status: "active" }, "Applications reopened")}><Unlock className="size-4" /> Reopen applications</Button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-2/60 p-4">
          <div>
            <p className="flex items-center gap-2 font-semibold"><Rocket className="size-4 text-accent" /> Promote this post</p>
            <p className="text-caption text-fg-2">{post.promoted ? "This post is promoted right now." : "Show it to more people in For you for 1, 3 or 7 days."}</p>
          </div>
          {post.promoted ? <Badge tone="accent">Promoted</Badge> : (
            <Button size="sm" onClick={() => setPromote(true)} disabled={post.visibility !== "everyone" || post.status !== "active"}>Promote</Button>
          )}
        </div>
        {!post.promoted && post.visibility !== "everyone" && <p className="text-caption text-fg-3">Only public posts can be promoted.</p>}
      </Card>
      <PromoteDialog open={promote} onClose={() => setPromote(false)} ctl={ctl} />
    </section>
  );
}

function Applications({ ctl }: { ctl: PostCtl }) {
  const { post, setPost } = ctl;
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ items: Application[] }>(`/api/posts/${post.id}/applications`);
  const [busy, setBusy] = useState<string | null>(null);
  const decide = async (a: Application, action: "accept" | "decline") => {
    setBusy(a.id);
    try {
      const r = await api<{ status: Application["status"]; conversationId?: string }>(`/api/applications/${a.id}`, { method: "PATCH", body: { action } });
      await mutate((d) => d && { items: d.items.map((x) => (x.id === a.id ? { ...x, status: r.status } : x)) }, { revalidate: false });
      if (r.status === "accepted") {
        setPost((p) => ({ ...p, counts: { ...p.counts, accepted: p.counts.accepted + 1 }, conversationId: r.conversationId ?? p.conversationId }));
        toast.success(`${a.applicant.nickname} joined the team chat`);
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  const items = data?.items ?? [];
  const pending = items.filter((a) => a.status === "pending").length;
  return (
    <section id="applications" className="scroll-mt-20">
      <SectionTitle action={post.conversationId ? <ButtonLink href={`/chats/${post.conversationId}`} size="sm" variant="soft"><MessageCircle className="size-4" /> Team chat</ButtonLink> : undefined}>
        Applications{pending ? ` · ${pending} waiting` : ""}
      </SectionTitle>
      <Card className="divide-y divide-line">
        {isLoading ? (
          <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : items.length === 0 ? (
          <p className="text-callout text-fg-2">No applications yet. Share your post to reach more people.</p>
        ) : (
          items.map((a) => (
            <div key={a.id} className="flex flex-wrap items-start gap-3 p-4">
              <Link href={`/u/${a.applicant.nickname}`}><Avatar src={a.applicant.avatarUrl} name={a.applicant.nickname} size={44} /></Link>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Link href={`/u/${a.applicant.nickname}`} className="hover:underline">{a.applicant.nickname}</Link>
                  <PlanBadge plan={a.applicant.plan} />
                </p>
                <p className="text-caption text-fg-3">
                  {[a.applicant.age !== null ? `${a.applicant.age}` : null, a.applicant.city, timeAgo(a.createdAt)].filter(Boolean).join(" · ")}
                </p>
                {a.message && <p className="mt-1.5 text-callout break-words whitespace-pre-wrap text-fg-2">{a.message}</p>}
              </div>
              {a.status === "pending" ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" loading={busy === a.id} onClick={() => decide(a, "decline")}><X className="size-4" /> Decline</Button>
                  <Button size="sm" loading={busy === a.id} onClick={() => decide(a, "accept")}><Check className="size-4" /> Accept</Button>
                </div>
              ) : (
                <Badge tone={a.status === "accepted" ? "success" : "neutral"}>{a.status === "accepted" ? "Accepted" : a.status === "declined" ? "Declined" : "Withdrawn"}</Badge>
              )}
            </div>
          ))
        )}
      </Card>
      {post.team?.eventAt && <p className="mt-2 text-caption text-fg-3">Meeting on {dateTime(post.team.eventAt)}</p>}
    </section>
  );
}
