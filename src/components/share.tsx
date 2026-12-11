"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { Check, Copy, Hash, Send, Share2, Users } from "lucide-react";
import { Modal } from "./ui/overlay";
import { Avatar, Button, Skeleton } from "./ui/core";
import { useToast } from "./ui/toast";
import { api } from "@/lib/client";
import type { ConversationItem, Post } from "@/lib/types";

/** Share a post: copy the link, the system share sheet, or send it into a chat. */
export function ShareDialog({ post, onClose, onShared }: { post: Post | null; onClose: () => void; onShared?: (shares: number) => void }) {
  return (
    <Modal open={!!post} onClose={onClose} title="Share" size="md">
      {post && <ShareBody key={post.id} post={post} onShared={onShared} />}
    </Modal>
  );
}

function ShareBody({ post, onShared }: { post: Post; onShared?: (shares: number) => void }) {
  const toast = useToast();
  const counted = useRef(false);
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState<Record<string, "busy" | "done">>({});
  const { data, isLoading } = useSWR<{ items: ConversationItem[] }>("/api/conversations");
  const link = typeof window !== "undefined" ? `${window.location.origin}/post/${post.id}` : `/post/${post.id}`;
  const count = () => {
    if (counted.current) return;
    counted.current = true;
    api<{ shares: number }>(`/api/posts/${post.id}/share`, { method: "POST" }).then((r) => onShared?.(r.shares)).catch(() => null);
  };
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const chats = (data?.items ?? []).filter((c) => !c.blocked).slice(0, 30);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3">
        <Button
          variant="secondary"
          size="lg"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              count();
            } catch {
              toast.error("Couldn't copy. Select the link and copy it manually.");
            }
          }}
        >
          {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          disabled={!canNative}
          onClick={async () => {
            try {
              await navigator.share({ title: post.title ?? `Post by ${post.author.nickname}`, url: link });
              count();
            } catch {
              /* dismissed */
            }
          }}
        >
          <Share2 className="size-4" /> More apps
        </Button>
      </div>
      <div>
        <p className="mb-2 text-caption font-semibold text-fg-3 uppercase">Send in a chat</p>
        {isLoading ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : chats.length === 0 ? (
          <p className="rounded-2xl bg-surface-2 px-4 py-5 text-center text-callout text-fg-2">No chats yet. Add friends to send posts to them.</p>
        ) : (
          <ul className="space-y-1">
            {chats.map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-surface-2">
                {c.kind === "direct" ? (
                  <Avatar src={c.avatarUrl} name={c.title} size={40} />
                ) : (
                  <span className="flex size-10 items-center justify-center rounded-full bg-surface-3 text-fg-2">{c.kind === "channel" ? <Hash className="size-5" /> : <Users className="size-5" />}</span>
                )}
                <span className="min-w-0 flex-1 truncate text-body font-semibold">{c.title}</span>
                <Button
                  size="sm"
                  variant={sent[c.id] === "done" ? "secondary" : "soft"}
                  loading={sent[c.id] === "busy"}
                  disabled={!!sent[c.id]}
                  onClick={async () => {
                    setSent((s) => ({ ...s, [c.id]: "busy" }));
                    try {
                      await api(`/api/conversations/${c.id}/messages`, { body: { sharedPostId: post.id } });
                      setSent((s) => ({ ...s, [c.id]: "done" }));
                      count();
                    } catch (e) {
                      setSent((s) => {
                        const n = { ...s };
                        delete n[c.id];
                        return n;
                      });
                      toast.error(e);
                    }
                  }}
                >
                  {sent[c.id] === "done" ? <><Check className="size-4" /> Sent</> : <><Send className="size-4" /> Send</>}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
