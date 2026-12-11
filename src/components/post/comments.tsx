"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { CornerDownRight, Flag, Send, Trash2, X } from "lucide-react";
import { Avatar, IconButton, PlanBadge, Skeleton, Empty } from "../ui/core";
import { Confirm, Modal } from "../ui/overlay";
import { useToast } from "../ui/toast";
import { useUser } from "../providers";
import { ReportDialog, type ReportTarget } from "../report";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import type { Comment, Post } from "@/lib/types";
import { MessageCircle } from "lucide-react";

export function Comments({ post, onCount, sheet }: { post: Post; onCount?: (delta: number) => void; sheet?: boolean }) {
  const me = useUser();
  const toast = useToast();
  const key = `/api/posts/${post.id}/comments`;
  const { data, isLoading, mutate } = useSWR<{ items: Comment[] }>(key);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [del, setDel] = useState<Comment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const top = items.filter((c) => !c.parentId);
  const replies = useMemo(() => {
    const m = new Map<string, Comment[]>();
    for (const c of items) if (c.parentId) m.set(c.parentId, [...(m.get(c.parentId) ?? []), c]);
    return m;
  }, [items]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      const r = await api<{ comment: Comment }>(key, { body: { body, parentId: replyTo?.id ?? null } });
      await mutate({ items: [...items, r.comment] }, { revalidate: false });
      setText("");
      setReplyTo(null);
      onCount?.(1);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const row = (c: Comment, reply = false) => (
    <div key={c.id} className={cn("flex gap-3", reply && "mt-3")}>
      <Link href={`/u/${c.author.nickname}`} className="shrink-0">
        <Avatar src={c.author.avatarUrl} name={c.author.nickname} size={reply ? 28 : 36} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-caption">
          <Link href={`/u/${c.author.nickname}`} className="font-semibold hover:underline">{c.author.nickname}</Link>
          <PlanBadge plan={c.author.plan} />
          {c.author.id === post.author.id && <span className="rounded-md bg-accent-soft px-1.5 text-[11px] font-semibold text-accent">Author</span>}
          <span className="text-fg-3">· {timeAgo(c.createdAt)}</span>
        </div>
        <p className="mt-0.5 text-body leading-relaxed break-words whitespace-pre-wrap">{c.body}</p>
        <div className="mt-1 flex items-center gap-4 text-micro font-semibold text-fg-3">
          <button
            type="button"
            className="hover:text-fg"
            onClick={() => {
              setReplyTo(c.parentId ? items.find((x) => x.id === c.parentId) ?? c : c);
              input.current?.focus();
            }}
          >
            Reply
          </button>
          {c.author.id !== me.id && (
            <button type="button" className="flex items-center gap-1 hover:text-fg" onClick={() => setReport({ type: "comment", id: c.id, label: `${c.author.nickname}'s comment` })}>
              <Flag className="size-3" /> Report
            </button>
          )}
          {c.canDelete && (
            <button type="button" className="flex items-center gap-1 hover:text-danger" onClick={() => setDel(c)}>
              <Trash2 className="size-3" /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className={cn(sheet && "flex min-h-[50dvh] flex-col")}>
      <div className="flex-1 space-y-5">
        {isLoading ? (
          [0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="size-9 rounded-full" />
              <div className="flex-1 space-y-2"><Skeleton className="h-3 w-32" /><Skeleton className="h-4 w-full" /></div>
            </div>
          ))
        ) : top.length === 0 ? (
          <Empty icon={<MessageCircle />} title="No comments yet" text="Start the conversation." className="py-8" />
        ) : (
          top.map((c) => (
            <div key={c.id}>
              {row(c)}
              {(replies.get(c.id) ?? []).length > 0 && (
                <div className="mt-1 ml-12 border-l border-line pl-3">{(replies.get(c.id) ?? []).map((r) => row(r, true))}</div>
              )}
            </div>
          ))
        )}
      </div>
      <div className={cn("bg-surface pt-3", sheet ? "sticky bottom-0 -mx-6 -mb-6 border-t border-line px-6 pb-4" : "mt-6")}>
        {replyTo && (
          <div className="mb-2 flex items-center gap-2 text-caption text-fg-2">
            <CornerDownRight className="size-4" /> Replying to <strong className="text-fg">{replyTo.author.nickname}</strong>
            <IconButton label="Cancel reply" className="ml-auto size-7" onClick={() => setReplyTo(null)}><X className="size-4" /></IconButton>
          </div>
        )}
        <div className="flex items-end gap-2">
          <Avatar src={me.avatarUrl} name={me.nickname} size={36} className="mb-1 hidden sm:inline-flex" />
          <textarea
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            maxLength={1000}
            rows={1}
            placeholder={replyTo ? "Write a reply…" : "Add a comment…"}
            className="max-h-32 min-h-11 flex-1 resize-none rounded-[22px] border border-line bg-surface-2/60 px-4 py-2.5 text-body outline-none focus:border-accent"
          />
          <IconButton label="Send" onClick={send} disabled={busy || !text.trim()} className="mb-0.5 bg-accent text-white hover:bg-accent disabled:opacity-40">
            <Send className="size-[18px]" />
          </IconButton>
        </div>
      </div>
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title="Delete comment?"
        text="This can't be undone."
        confirmLabel="Delete"
        danger
        loading={deleting}
        onConfirm={async () => {
          if (!del) return;
          setDeleting(true);
          try {
            await api(`/api/comments/${del.id}`, { method: "DELETE" });
            const gone = new Set([del.id, ...items.filter((x) => x.parentId === del.id).map((x) => x.id)]);
            await mutate({ items: items.filter((x) => !gone.has(x.id)) }, { revalidate: false });
            onCount?.(-gone.size);
            setDel(null);
          } catch (e) {
            toast.error(e);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}

export function CommentsSheet({ post, open, onClose, onCount }: { post: Post; open: boolean; onClose: () => void; onCount?: (d: number) => void }) {
  return (
    <Modal open={open} onClose={onClose} title={`Comments${post.counts.comments ? ` · ${post.counts.comments}` : ""}`} size="lg">
      <Comments post={post} onCount={onCount} sheet />
    </Modal>
  );
}
