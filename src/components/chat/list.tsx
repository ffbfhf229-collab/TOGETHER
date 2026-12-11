"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Archive, ArchiveRestore, Bell, BellOff, ChevronLeft, Globe2, MessageCircle, MoreHorizontal, Pin, PinOff, Plus, Search, Users } from "lucide-react";
import { Avatar, ButtonLink, Empty, IconButton, Skeleton, ErrorState } from "../ui/core";
import { Menu } from "../ui/overlay";
import { useToast } from "../ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import type { ConversationItem } from "@/lib/types";
import { NewGroupDialog } from "./new-group";
import { HeaderSearchButton } from "../search";

type SearchHit = { conversationId: string; messageId: string; title: string; snippet: string; senderNickname: string | null; createdAt: string };

export function ChatList({ activeId }: { activeId: string | null }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: ConversationItem[] }>("/api/conversations");
  const toast = useToast();
  const [q, setQ] = useState("");
  const [group, setGroup] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const term = q.trim().toLowerCase();
  const all = useMemo(() => (data?.items ?? []).filter((c) => c.title.toLowerCase().includes(term)), [data, term]);
  const archived = useMemo(() => (data?.items ?? []).filter((c) => c.archived), [data]);
  // Searching looks through every chat, archived ones included.
  const items = term ? all : all.filter((c) => c.archived === showArchived);
  const archivedUnread = archived.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0);
  // Message contents are searched on the server (only conversations you can read).
  const { data: found } = useSWR<{ items: SearchHit[] }>(term.length >= 2 ? `/api/conversations/search?q=${encodeURIComponent(term)}` : null, { keepPreviousData: true });
  const hits = (found?.items ?? []).filter((h) => !items.some((c) => c.id === h.conversationId));
  const viewingArchive = showArchived && !term;

  const update = async (c: ConversationItem, body: Partial<Pick<ConversationItem, "pinned" | "archived" | "muted">>, done: string) => {
    try {
      await api(`/api/conversations/${c.id}`, { method: "PATCH", body });
      toast.success(done);
      await mutate();
      if (body.archived === false && archived.length <= 1) setShowArchived(false);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-4 pt-5 pb-3">
        {viewingArchive ? (
          <>
            <IconButton label="Back to chats" onClick={() => setShowArchived(false)} className="-ml-2"><ChevronLeft className="size-5" /></IconButton>
            <h1 className="flex-1 font-display text-title-1 font-semibold">Archived</h1>
          </>
        ) : (
          <>
            <h1 className="flex-1 font-display text-title-1 font-semibold">Messages</h1>
            <HeaderSearchButton />
            <IconButton label="New group" onClick={() => setGroup(true)} className="bg-surface-2"><Plus className="size-5" /></IconButton>
          </>
        )}
      </div>
      <div className="px-4 pb-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-fg-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people, groups and messages" aria-label="Search chats and messages" className="h-10 w-full rounded-[12px] pr-4 pl-10 text-body border border-line bg-surface-2 shadow-[inset_0_1px_0_var(--highlight)] outline-none transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-fg-3 hover:border-line-strong focus:border-[color-mix(in_srgb,var(--accent)_70%,transparent)] focus:bg-surface focus:shadow-[0_0_0_3px_var(--accent-soft)]" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 scrollbar-thin">
        {isLoading ? (
          <div role="status" aria-label="Loading chats">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 px-2.5 py-2.5">
                <Skeleton className="size-[50px] shrink-0 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-3.5 w-48 max-w-full" /></div>
              </div>
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data?.items.length ? (
          <Empty
            icon={<MessageCircle />}
            title="No chats yet"
            text="Chats open with friends, with teams you join and in groups you create."
            action={<ButtonLink href="/friends" variant="soft">Find friends</ButtonLink>}
          />
        ) : (
          <>
            {!term && !showArchived && archived.length > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className="flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2 text-left transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_4%,transparent)]"
              >
                <span className="flex size-[50px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg-2"><Archive className="size-5" /></span>
                <span className="flex-1 text-body font-semibold">Archived</span>
                <span className="text-caption text-fg-3">{archived.length}</span>
                {archivedUnread > 0 && <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] leading-5 font-semibold text-white">{archivedUnread > 99 ? "99+" : archivedUnread}</span>}
              </button>
            )}
            {viewingArchive && !items.length && (
              <p className="px-4 py-6 text-center text-callout text-fg-3">No archived chats.</p>
            )}
            {items.map((c) => (
              <div key={c.id} className="group relative">
                <Link
                  href={`/chats/${c.id}`}
                  aria-current={activeId === c.id ? "page" : undefined}
                  className={cn("flex items-center gap-3 rounded-[14px] px-2.5 py-2.5 transition-colors duration-150", activeId === c.id ? "bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)]" : "hover:bg-[color-mix(in_srgb,var(--fg)_4%,transparent)]")}
                >
                  {c.kind === "direct" || c.kind === "intro" ? (
                    <span className="relative">
                      <Avatar src={c.avatarUrl} name={c.title} size={50} />
                      {c.kind === "intro" && <span className="absolute -right-0.5 -bottom-0.5 flex size-5 items-center justify-center rounded-full border-2 border-surface bg-accent text-white"><Globe2 className="size-3" /></span>}
                    </span>
                  ) : (
                    <span className="flex size-[50px] shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Users className="size-6" /></span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={cn("truncate text-body", c.unread ? "font-semibold" : "font-medium")}>{c.title}</span>
                      {c.muted && <BellOff className="size-3.5 shrink-0 text-fg-3" aria-label="Muted" />}
                      {c.kind === "intro" && <span className="shrink-0 rounded-full bg-accent-soft px-1.5 text-[10px] font-semibold text-accent uppercase">{c.closed ? "Ended" : "Planet"}</span>}
                      {term && c.archived && <span className="shrink-0 rounded-full bg-surface-2 px-1.5 text-[10px] font-semibold text-fg-3 uppercase">Archived</span>}
                      {c.lastMessage && <span className="ml-auto shrink-0 text-micro text-fg-3">{timeAgo(c.lastMessage.createdAt)}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={cn("truncate text-callout", c.unread ? "font-semibold text-fg" : "text-fg-3")}>
                        {c.blocked
                          ? "Blocked"
                          : c.lastMessage
                            ? `${c.kind === "group" && c.lastMessage.senderNickname && c.lastMessage.kind !== "system" && c.lastMessage.kind !== "call" ? `${c.lastMessage.senderNickname}: ` : ""}${c.lastMessage.body}`
                            : c.kind === "group" ? `${c.memberCount} ${c.memberCount === 1 ? "member" : "members"}` : "No messages yet"}
                      </span>
                      {c.pinned && !c.unread && <Pin className="ml-auto size-3.5 shrink-0 rotate-45 text-fg-3" aria-label="Pinned" />}
                      {c.unread > 0 && <span className="ml-auto min-w-5 shrink-0 rounded-full bg-accent px-1.5 text-center text-[11px] leading-5 font-semibold text-white">{c.unread > 99 ? "99+" : c.unread}</span>}
                    </span>
                  </span>
                </Link>
                {/* Quick actions on devices with a pointer; on touch screens they're in the chat's own menu. */}
                <Menu
                  className="absolute top-2 right-2 hidden opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:block"
                  trigger={(p) => (
                    <button {...p} type="button" aria-label={`Options for ${c.title}`} className="glass-panel glass-strong flex size-8 items-center justify-center rounded-full text-fg-2 hover:text-fg">
                      <MoreHorizontal className="size-4" />
                    </button>
                  )}
                  items={[
                    { label: c.pinned ? "Unpin" : "Pin to top", icon: c.pinned ? <PinOff /> : <Pin />, onSelect: () => update(c, { pinned: !c.pinned }, c.pinned ? "Unpinned" : "Pinned to the top") },
                    { label: c.muted ? "Unmute" : "Mute", icon: c.muted ? <Bell /> : <BellOff />, onSelect: () => update(c, { muted: !c.muted }, c.muted ? "Notifications on" : "Muted") },
                    { label: c.archived ? "Unarchive" : "Archive", icon: c.archived ? <ArchiveRestore /> : <Archive />, onSelect: () => update(c, { archived: !c.archived }, c.archived ? "Back in your chats" : "Archived") },
                  ]}
                />
              </div>
            ))}
          </>
        )}
        {term.length >= 2 && hits.length > 0 && (
          <div className="mt-3 px-2.5">
            <p className="text-overline-label mb-1">In messages</p>
            {hits.map((h) => (
              <Link key={h.messageId} href={`/chats/${h.conversationId}`} className={cn("block rounded-[12px] px-2.5 py-2 transition-colors duration-150", activeId === h.conversationId ? "bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)]" : "hover:bg-[color-mix(in_srgb,var(--fg)_4%,transparent)]")}>
                <span className="flex items-center gap-2 text-callout font-semibold"><span className="truncate">{h.title}</span><span className="ml-auto shrink-0 text-micro font-normal text-fg-3">{timeAgo(h.createdAt)}</span></span>
                <span className="line-clamp-2 text-caption text-fg-2">{h.senderNickname ? <strong className="font-semibold">{h.senderNickname}: </strong> : null}{h.snippet}</span>
              </Link>
            ))}
          </div>
        )}
        {term.length >= 2 && !items.length && !hits.length && data?.items.length ? <p className="px-4 py-6 text-center text-callout text-fg-3">No chats or messages match “{q.trim()}”.</p> : null}
      </div>
      <NewGroupDialog open={group} onClose={() => setGroup(false)} />
    </div>
  );
}
