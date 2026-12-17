"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import useSWR, { useSWRConfig } from "swr";
import { AnimatePresence, motion } from "motion/react";
import { Check, CheckCheck, Copy, CornerUpLeft, Flag, ImagePlus, Loader2, Lock, MoreHorizontal, Pencil, Phone, PhoneMissed, Send, SmilePlus, Trash2, Video, X } from "lucide-react";
import { Avatar, Button, Spinner, ErrorState } from "../ui/core";
import { Menu } from "../ui/overlay";
import { useToast } from "../ui/toast";
import { useBadges, useUser } from "../providers";
import { ReportDialog, type ReportTarget } from "../report";
import { useUploader } from "../pickers";
import { api, type Uploaded } from "@/lib/client";
import { playSound } from "@/lib/sound";
import { cn } from "@/lib/cn";
import { useTopicStream } from "@/lib/realtime";
import { MESSAGE_EDIT_MINUTES, MESSAGE_REACTIONS } from "@/lib/constants";
import type { Message, UserMini } from "@/lib/types";
import { MicButton, VoicePlayer, VoiceRecorder } from "./voice";
import { ReactionIcon } from "./reaction-icon";
import { SafetyHold, safetyHoldFrom, type SafetyHoldState } from "./safety-hold";

export type ConversationDetail = {
  id: string;
  kind: "direct" | "group" | "channel" | "intro";
  closed?: boolean;
  canCall?: boolean;
  presence?: { online: boolean; lastActiveAt: string | null } | null;
  otherReadAt?: string | null;
  matchId?: string | null;
  title: string;
  postId: string | null;
  communityId: string | null;
  myRole: string | null;
  muted: boolean;
  pinned?: boolean;
  archived?: boolean;
  other: UserMini | null;
  canSend: boolean;
  reason: string | null;
  members: (Omit<UserMini, "role"> & { role: string })[];
};

type Page = { items: Message[]; hasMore: boolean };

function merge(store: Map<string, Message>, items: Message[]) {
  const next = new Map(store);
  for (const m of items) next.set(m.id, m);
  return next;
}

/** Applies one member's reaction change (emoji, or null to remove) to a message. */
function withReaction(m: Message, userId: string, emoji: string | null): Message {
  const groups = m.reactions
    .map((g) => ({ ...g, userIds: g.userIds.filter((u) => u !== userId) }))
    .filter((g) => g.userIds.length > 0);
  if (emoji) {
    const g = groups.find((x) => x.emoji === emoji);
    if (g) g.userIds = [...g.userIds, userId];
    else groups.push({ emoji, count: 1, userIds: [userId] });
  }
  return { ...m, reactions: groups.map((g) => ({ ...g, count: g.userIds.length })) };
}

const snippet = (m: Pick<Message, "body" | "kind">) =>
  m.body || (m.kind === "image" ? "Photo" : m.kind === "audio" ? "Voice message" : m.kind === "post" ? "Shared a post" : "Message");

const reducedMotion = () => {
  const pref = document.documentElement.dataset.motion;
  return pref === "reduced" || (pref !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
};

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Messages and composer for any conversation (direct, group, community channel). */
export function ChatThread({ conv, className }: { conv: ConversationDetail; className?: string }) {
  const me = useUser();
  const { refresh } = useBadges();
  const { mutate: globalMutate } = useSWRConfig();
  const key = `/api/conversations/${conv.id}/messages`;
  const [store, setStore] = useState<Map<string, Message>>(() => new Map());
  const [hasOlder, setHasOlder] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, { nickname: string; until: number }>>({});
  // "Now", refreshed every 30 s: decides whether a message can still be edited.
  const [now, setNow] = useState(() => Date.now());
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<Page>(key, { onSuccess: (d) => setStore((s) => merge(s, d.items)) });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Local changes (reactions, edits, deletions) win over the last page fetched.
  const messages = useMemo(() => {
    const all = merge(new Map((data?.items ?? []).map((m) => [m.id, m])), Array.from(store.values()));
    return Array.from(all.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [store, data]);
  const latest = useRef(messages);
  useLayoutEffect(() => {
    latest.current = messages;
  });
  const patchMessage = useCallback((id: string, fn: (m: Message) => Message) => {
    setStore((s) => {
      const m = s.get(id) ?? latest.current.find((x) => x.id === id);
      return m ? new Map(s).set(id, fn(m)) : s;
    });
  }, []);
  const refreshOne = useCallback(async (id: string) => {
    try {
      const r = await api<{ message: Message }>(`/api/messages/${id}`);
      setStore((s) => merge(s, [r.message]));
    } catch {
      /* no longer visible to you */
    }
  }, []);

  const olderAvailable = hasOlder ?? data?.hasMore ?? false;
  const lastId = messages[messages.length - 1]?.id;
  const oneToOne = conv.kind === "direct" || conv.kind === "intro";
  const [readAt, setReadAt] = useState<string | null>(conv.otherReadAt ?? null);
  // My newest message the other person has already seen (read receipt).
  const seenId = useMemo(() => {
    if (!oneToOne || !readAt) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.sender?.id === me.id && m.kind !== "system" && m.kind !== "call") return m.createdAt <= readAt ? m.id : null;
    }
    return null;
  }, [messages, readAt, oneToOne, me.id]);

  useTopicStream(`conversation=${conv.id}`, {
    message: () => {
      setTyping({});
      void mutate();
    },
    message_deleted: (d: { id?: string }) => {
      if (d.id) patchMessage(d.id, (m) => ({ ...m, status: m.status === "visible" ? "deleted" : m.status, body: "", media: null, sharedPost: null, reactions: [], replyTo: null }));
      void mutate();
    },
    message_edited: (d: { id?: string }) => {
      if (d.id) void refreshOne(d.id);
    },
    reaction: (d: { id?: string; userId?: string; emoji?: string | null }) => {
      if (d.id && d.userId && d.userId !== me.id) patchMessage(d.id, (m) => withReaction(m, d.userId!, d.emoji ?? null));
    },
    typing: (d: { userId?: string; nickname?: string }) => {
      if (!d.userId || d.userId === me.id || !d.nickname) return;
      const entry = { nickname: d.nickname, until: Date.now() + 6000 };
      setTyping((t) => ({ ...t, [d.userId!]: entry }));
    },
    read: (d: { userId?: string; at?: string }) => {
      if (d.userId && d.userId !== me.id && d.at) setReadAt(d.at);
    },
    __reconnect: () => void mutate(),
  });

  // Typing signals fade out on their own if no message follows.
  useEffect(() => {
    const entries = Object.values(typing);
    if (!entries.length) return;
    const wait = Math.max(200, Math.min(...entries.map((e) => e.until)) - Date.now());
    const t = setTimeout(() => setTyping((cur) => Object.fromEntries(Object.entries(cur).filter(([, v]) => v.until > Date.now()))), wait);
    return () => clearTimeout(t);
  }, [typing]);
  const typingNames = Object.values(typing).map((t) => t.nickname);

  // Mark as read when new messages arrive.
  useEffect(() => {
    if (!lastId) return;
    const t = setTimeout(() => {
      api(`/api/conversations/${conv.id}/read`, { method: "POST" })
        .then(() => {
          refresh();
          globalMutate("/api/conversations");
        })
        .catch(() => null);
    }, 400);
    return () => clearTimeout(t);
  }, [lastId, conv.id, refresh, globalMutate]);

  // Stick to the bottom unless the reader scrolled up.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const restore = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (restore.current !== null) {
      el.scrollTop = el.scrollHeight - restore.current;
      restore.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, lastId, typingNames.length]);
  // The list shrinks when the composer grows (reply or edit bar, longer text): keep the newest message in view.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const loadOlder = async () => {
    const first = messages[0];
    const el = scroller.current;
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const r = await api<Page>(`${key}?before=${encodeURIComponent(first.createdAt)}`);
      if (el) restore.current = el.scrollHeight - el.scrollTop;
      setStore((s) => merge(s, r.items));
      setHasOlder(r.hasMore);
    } catch (e) {
      toast.error(e);
    } finally {
      setLoadingOlder(false);
    }
  };

  const del = async (m: Message) => {
    try {
      await api(`/api/messages/${m.id}`, { method: "DELETE" });
      patchMessage(m.id, (x) => ({ ...x, status: m.sender?.id === me.id ? "deleted" : "removed", body: "", media: null, sharedPost: null, reactions: [], replyTo: null }));
      if (replyTo?.id === m.id) setReplyTo(null);
      if (editing?.id === m.id) setEditing(null);
    } catch (e) {
      toast.error(e);
    }
  };
  const react = async (m: Message, emoji: string | null) => {
    patchMessage(m.id, (x) => withReaction(x, me.id, emoji));
    try {
      await api(`/api/messages/${m.id}/reactions`, emoji ? { method: "PUT", body: { emoji } } : { method: "DELETE" });
    } catch (e) {
      toast.error(e);
      void refreshOne(m.id);
    }
  };
  const copy = async (m: Message) => {
    try {
      await navigator.clipboard.writeText(m.body);
      toast.success("Copied");
    } catch {
      toast.info("Copying isn't allowed here. Select the text instead.");
    }
  };
  const jumpTo = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      toast.info("That message is further up. Load earlier messages to see it.");
      return;
    }
    el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600);
  };
  const editable = (m: Message) =>
    m.sender?.id === me.id && m.kind === "text" && m.status === "visible" && now - Date.parse(m.createdAt) < MESSAGE_EDIT_MINUTES * 60_000;
  const startEdit = (m: Message) => {
    setReplyTo(null);
    setEditing(m);
  };
  const startReply = (m: Message) => {
    setEditing(null);
    setReplyTo(m);
  };
  const canModerate = conv.kind === "channel" && (conv.myRole === "owner" || conv.myRole === "moderator");
  const showNames = conv.kind !== "direct";

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4 scrollbar-thin sm:px-6"
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center"><Spinner /></div>
        ) : error && !messages.length ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : (
          <>
            {olderAvailable && (
              <div className="mb-4 flex justify-center">
                <Button size="sm" variant="secondary" loading={loadingOlder} onClick={loadOlder}>Load earlier messages</Button>
              </div>
            )}
            {!olderAvailable && (
              <div className="mx-auto mb-6 max-w-sm text-center text-caption text-fg-3">
                <Lock className="mx-auto mb-2 size-4" />
                {conv.kind === "channel" ? "This is the start of the channel. Be kind and follow the community rules." : "This is the start of your conversation. Never share passwords or payment details, and report anything that feels wrong."}
              </div>
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
              const mine = m.sender?.id === me.id;
              const firstOfRun = newDay || !prev || prev.sender?.id !== m.sender?.id || prev.kind === "system" || !!m.replyTo || new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() > 5 * 60_000;
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="my-4 flex justify-center"><span className="text-micro font-semibold text-fg-3">{dayLabel(m.createdAt)}</span></div>}
                  {m.kind === "system" ? (
                    <p className="mx-auto my-3 max-w-md text-center text-caption text-fg-3">{m.body}</p>
                  ) : m.kind === "call" ? (
                    <CallRecord m={m} />
                  ) : (
                    <Bubble
                      m={m}
                      mine={mine}
                      myId={me.id}
                      first={firstOfRun}
                      showName={showNames && !mine && firstOfRun}
                      selected={selected === m.id}
                      flash={flash === m.id}
                      onSelect={() => setSelected((s) => (s === m.id ? null : m.id))}
                      onJump={jumpTo}
                      onReply={conv.canSend ? () => startReply(m) : undefined}
                      onReact={conv.canSend ? (e) => react(m, e) : undefined}
                      onEdit={editable(m) ? () => startEdit(m) : undefined}
                      onCopy={m.body ? () => copy(m) : undefined}
                      onDelete={mine || canModerate ? () => del(m) : undefined}
                      onReport={!mine && m.sender ? () => setReport({ type: "message", id: m.id, label: `a message from ${m.sender!.nickname}` }) : undefined}
                    />
                  )}
                  {m.id === seenId && (
                    <p className="mt-1 mr-10 flex items-center justify-end gap-1 text-[11px] font-semibold text-fg-3"><CheckCheck className="size-3.5 text-accent" /> Seen</p>
                  )}
                </Fragment>
              );
            })}
            {typingNames.length > 0 && <TypingLine names={typingNames} />}
          </>
        )}
      </div>
      {conv.canSend ? (
        <Composer
          convId={conv.id}
          replyTo={replyTo}
          editing={editing}
          onCancel={() => {
            setReplyTo(null);
            setEditing(null);
          }}
          onSent={(m) => {
            stick.current = true;
            setReplyTo(null);
            setStore((s) => merge(s, [m]));
          }}
          onEdited={(m) => {
            setEditing(null);
            setStore((s) => merge(s, [m]));
          }}
          onEditLast={() => {
            const last = [...messages].reverse().find((m) => m.sender?.id === me.id && m.kind !== "system" && m.kind !== "call");
            if (last && editable(last)) {
              startEdit(last);
              return true;
            }
            return false;
          }}
        />
      ) : (
        <div className="border-t border-line bg-surface px-4 py-4 text-center text-callout text-fg-2 pb-safe">{conv.reason ?? "You can't write in this conversation."}</div>
      )}
      <ReportDialog target={report} onClose={() => setReport(null)} />
    </div>
  );
}

function Bubble({
  m, mine, myId, first, showName, selected, flash, onSelect, onJump, onReply, onReact, onEdit, onCopy, onDelete, onReport,
}: {
  m: Message; mine: boolean; myId: string; first: boolean; showName: boolean; selected: boolean; flash: boolean;
  onSelect: () => void; onJump: (id: string) => void;
  onReply?: () => void; onReact?: (emoji: string | null) => void; onEdit?: () => void; onCopy?: () => void; onDelete?: () => void; onReport?: () => void;
}) {
  const gone = m.status !== "visible";
  const [picker, setPicker] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const myReaction = m.reactions.find((g) => g.userIds.includes(myId))?.emoji ?? null;
  useEffect(() => {
    if (!picker) return;
    const close = (e: MouseEvent) => !row.current?.contains(e.target as Node) && setPicker(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setPicker(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [picker]);
  // Touch screens have no hover: a tap on the bubble shows its actions.
  const tap = (e: ReactMouseEvent) => {
    if (!window.matchMedia("(hover: none)").matches) return;
    if ((e.target as HTMLElement).closest("a,button,audio")) return;
    onSelect();
  };
  const menu = [
    ...(onReply ? [{ label: "Reply", icon: <CornerUpLeft />, onSelect: onReply }] : []),
    ...(onReact ? [{ label: "React", icon: <SmilePlus />, onSelect: () => setPicker(true) }] : []),
    ...(onEdit ? [{ label: "Edit", icon: <Pencil />, onSelect: onEdit }] : []),
    ...(onCopy ? [{ label: "Copy text", icon: <Copy />, onSelect: onCopy }] : []),
    ...(onDelete ? [{ label: mine ? "Delete" : "Remove", icon: <Trash2 />, onSelect: onDelete, danger: true }] : []),
    ...(onReport ? [{ label: "Report", icon: <Flag />, onSelect: onReport, danger: true }] : []),
  ];
  return (
    <div
      ref={row}
      id={`msg-${m.id}`}
      className={cn("bubble-in group flex items-end gap-2 rounded-[14px] transition-colors duration-700", mine ? "flex-row-reverse" : "flex-row", first ? "mt-3" : "mt-0.5", flash && "bg-accent-soft")}
    >
      <div className="w-8 shrink-0">
        {!mine && first && m.sender && (
          <Link href={`/u/${m.sender.nickname}`}><Avatar src={m.sender.avatarUrl} name={m.sender.nickname} size={32} /></Link>
        )}
      </div>
      <div className={cn("relative flex max-w-[78%] flex-col sm:max-w-[65%]", mine ? "items-end" : "items-start")}>
        {showName && m.sender && <span className="mb-1 ml-1 text-micro font-semibold text-fg-2">{m.sender.nickname}</span>}
        {gone ? (
          <span className="rounded-[20px] bg-surface-2/60 px-3.5 py-2 text-callout text-fg-3 italic">{m.status === "removed" ? "Removed by a moderator" : "Message deleted"}</span>
        ) : (
          <div onClick={tap} className={cn("overflow-hidden rounded-[20px] text-body leading-relaxed", !first && (mine ? "rounded-tr-[6px]" : "rounded-tl-[6px]"), mine ? "bg-accent-grad text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_6px_18px_-10px_var(--accent-fill)]" : "border border-[var(--card-edge)] text-fg shadow-[inset_0_1px_0_var(--card-hi)] [background:var(--card-sheen),var(--card-fill)]", m.kind === "image" && !m.replyTo && "bg-transparent shadow-none")}>
            {m.replyTo && (
              <button
                type="button"
                onClick={() => !m.replyTo!.gone && onJump(m.replyTo!.id)}
                disabled={m.replyTo.gone}
                aria-label={m.replyTo.gone ? "Reply to a deleted message" : `Show the message from ${m.replyTo.senderNickname ?? "a member"}`}
                className={cn("mx-1.5 mt-1.5 block w-[calc(100%-12px)] min-w-40 rounded-[14px] border-l-[3px] px-2.5 py-1.5 text-left text-caption leading-snug transition", mine ? "border-white/70 bg-white/15 hover:bg-white/20" : "border-accent bg-surface hover:bg-surface/70")}
              >
                {m.replyTo.gone ? (
                  <span className="italic opacity-75">Message deleted</span>
                ) : (
                  <>
                    <span className={cn("block font-semibold", mine ? "text-white" : "text-accent")}>{m.replyTo.senderNickname ?? "Member"}</span>
                    <span className="line-clamp-2 opacity-85">{m.replyTo.body}</span>
                  </>
                )}
              </button>
            )}
            {m.media && m.media.kind === "audio" ? (
              <VoicePlayer src={m.media.url} durationMs={m.media.durationMs} mine={mine} />
            ) : m.media && (
              <a href={m.media.url} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.media.url} alt="" className={cn("max-h-80 w-full max-w-xs object-cover", m.replyTo ? "mt-1.5" : "rounded-[20px]")} loading="lazy" />
              </a>
            )}
            {m.sharedPost ? (
              <Link href={`/post/${m.sharedPost.id}`} className={cn("block w-64 max-w-full p-2", mine ? "text-white" : "")}>
                <span className={cn("flex gap-3 rounded-[14px] p-2.5", mine ? "bg-white/15" : "bg-surface")}>
                  {m.sharedPost.thumbUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.sharedPost.thumbUrl} alt="" className="size-14 shrink-0 rounded-[10px] object-cover" />
                  )}
                  <span className="min-w-0">
                    <span className="block text-micro font-semibold opacity-75">{m.sharedPost.authorNickname}</span>
                    <span className="line-clamp-2 text-callout font-semibold">{m.sharedPost.title ?? m.sharedPost.body}</span>
                  </span>
                </span>
              </Link>
            ) : m.kind === "post" ? (
              <span className="block px-3.5 py-2 text-callout italic opacity-80">This post is no longer available</span>
            ) : null}
            {m.body && (
              <p className="px-3.5 py-2 break-words whitespace-pre-wrap">
                {m.body}
                {m.editedAt && <span className="ml-1.5 text-[11px] whitespace-nowrap opacity-65" title={`Edited at ${clock(m.editedAt)}`}>edited</span>}
              </p>
            )}
          </div>
        )}
        {!gone && m.reactions.length > 0 && (
          <div className={cn("relative z-[1] -mt-1.5 flex flex-wrap gap-1 px-1.5", mine ? "justify-end" : "justify-start")}>
            {m.reactions.map((g) => {
              const pressed = g.emoji === myReaction;
              return (
                <button
                  key={g.emoji}
                  type="button"
                  aria-pressed={pressed}
                  aria-label={`${g.emoji} ${g.count} ${g.count === 1 ? "reaction" : "reactions"}${pressed ? ", including yours" : ""}`}
                  disabled={!onReact}
                  onClick={() => onReact?.(pressed ? null : g.emoji)}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-full border px-1.5 text-micro font-semibold shadow-sm transition enabled:active:scale-95",
                    pressed ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-surface text-fg-2 enabled:hover:bg-surface-2",
                  )}
                >
                  <ReactionIcon reaction={g.emoji} className="size-3.5" />
                  {g.count > 1 && <span>{g.count}</span>}
                </button>
              );
            })}
          </div>
        )}
        <AnimatePresence>
          {picker && onReact && (
            <motion.div
              role="menu"
              aria-label="Reactions"
              initial={{ opacity: 0, y: 6, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 600, damping: 36 }}
              style={{ transformOrigin: mine ? "bottom right" : "bottom left" }}
              className={cn("glass-panel glass-strong absolute bottom-full z-50 mb-2 flex gap-0.5 rounded-full p-1", mine ? "right-0" : "left-0")}
            >
              {MESSAGE_REACTIONS.map((e) => (
                <button
                  key={e}
                  type="button"
                  role="menuitemradio"
                  aria-checked={myReaction === e}
                  aria-label={`React with ${e}`}
                  onClick={() => {
                    setPicker(false);
                    onReact(myReaction === e ? null : e);
                  }}
                  className={cn("flex size-9 items-center justify-center rounded-full text-[20px] transition hover:scale-110 hover:bg-[color-mix(in_srgb,var(--fg)_8%,transparent)] active:scale-95", myReaction === e && "bg-accent-soft")}
                >
                  <ReactionIcon reaction={e} className="size-5" />
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className={cn("mb-1 flex items-center gap-0.5 transition", mine && "flex-row-reverse", selected || picker ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100")}>
        <span className="px-1 text-[11px] text-fg-3">{clock(m.createdAt)}</span>
        {!gone && onReact && (
          <button type="button" aria-label="React" aria-expanded={picker} onClick={() => setPicker((p) => !p)} className="flex size-7 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg">
            <SmilePlus className="size-4" />
          </button>
        )}
        {!gone && onReply && (
          <button type="button" aria-label="Reply" onClick={onReply} className="flex size-7 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg">
            <CornerUpLeft className="size-4" />
          </button>
        )}
        {!gone && menu.length > 0 && (
          <Menu
            align={mine ? "end" : "start"}
            side="top"
            trigger={(p) => (
              <button {...p} type="button" aria-label="Message options" className="flex size-7 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg"><MoreHorizontal className="size-4" /></button>
            )}
            items={menu}
          />
        )}
      </div>
    </div>
  );
}

function TypingLine({ names }: { names: string[] }) {
  const text = names.length === 1 ? `${names[0]} is typing` : names.length === 2 ? `${names[0]} and ${names[1]} are typing` : "Several people are typing";
  return (
    <div role="status" className="mt-3 ml-10 flex items-center gap-2 text-caption text-fg-3">
      <span aria-hidden className="flex items-center gap-1 rounded-full bg-surface-2 px-3 py-2.5">
        {[0, 1, 2].map((i) => <span key={i} className="typing-dot size-1.5 rounded-full bg-fg-3" style={{ animationDelay: `${i * 0.16}s` }} />)}
      </span>
      {text}
    </div>
  );
}

function CallRecord({ m }: { m: Message }) {
  const missed = /^(Missed|Declined)|couldn't/.test(m.body);
  const video = /video/i.test(m.body);
  return (
    <div className="my-3 flex justify-center">
      <span className={cn("inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-caption font-semibold", missed ? "border-danger/30 text-danger" : "border-line text-fg-2")}>
        {missed ? <PhoneMissed className="size-4" /> : video ? <Video className="size-4" /> : <Phone className="size-4" />}
        {m.body}
        <span className="font-normal text-fg-3">{clock(m.createdAt)}</span>
      </span>
    </div>
  );
}

function Composer({
  convId, replyTo, editing, onCancel, onSent, onEdited, onEditLast,
}: {
  convId: string;
  replyTo: Message | null;
  editing: Message | null;
  onCancel: () => void;
  onSent: (m: Message) => void;
  onEdited: (m: Message) => void;
  onEditLast: () => boolean;
}) {
  const me = useUser();
  const toast = useToast();
  const [recording, setRecording] = useState(false);
  const [text, setText] = useState("");
  const [image, setImage] = useState<Uploaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [hold, setHold] = useState<SafetyHoldState | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const { upload, progress } = useUploader("message");

  // Editing borrows the box: the draft comes back when the edit is saved or cancelled.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  if ((editing?.id ?? null) !== editingId) {
    setEditingId(editing?.id ?? null);
    if (editing) {
      if (!editingId) setDraft(text);
      setText(editing.body);
    } else {
      setText(draft);
    }
  }
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight leaves out the border; without it an empty box shows a scrollbar.
    el.style.height = `${Math.min(160, el.scrollHeight + el.offsetHeight - el.clientHeight)}px`;
  }, [text]);
  useEffect(() => {
    if (!editing && !replyTo) return;
    const el = area.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [editing, replyTo]);

  const typingPing = () => {
    const t = Date.now();
    if (t - lastTyping.current < 3000) return;
    lastTyping.current = t;
    void api(`/api/conversations/${convId}/typing`, { method: "POST" }).catch(() => null);
  };

  const send = async () => {
    const body = text.trim();
    if (busy) return;
    if (editing) {
      if (!body) return;
      setBusy(true);
      try {
        const r = await api<{ message: Message }>(`/api/messages/${editing.id}`, { method: "PATCH", body: { body } });
        setHold(null);
        onEdited(r.message);
      } catch (e) {
        const h = safetyHoldFrom(e, body);
        if (h) setHold(h);
        else toast.error(e);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!body && !image) return;
    setBusy(true);
    try {
      const r = await api<{ message: Message; safetyNotice?: string | null }>(`/api/conversations/${convId}/messages`, { body: { body, mediaId: image?.id, replyToId: replyTo?.id } });
      playSound("send");
      setText("");
      setImage(null);
      lastTyping.current = 0;
      setHold(r.safetyNotice ? { tone: "notice", text: r.safetyNotice } : null);
      onSent(r.message);
      area.current?.focus();
    } catch (e) {
      const h = safetyHoldFrom(e, body);
      if (h) setHold(h);
      else toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const replyName = replyTo ? (replyTo.sender?.id === me.id ? "yourself" : (replyTo.sender?.nickname ?? "a message")) : "";
  return (
    <div className="border-t border-line bg-surface px-3 py-3 pb-[max(env(safe-area-inset-bottom),12px)] sm:px-6">
      {hold && <SafetyHold key={hold.decisionId ?? hold.text} hold={hold} onClose={() => setHold(null)} />}
      {(replyTo || editing) && (
        <div className="mb-2 flex items-center gap-3 rounded-[14px] bg-surface-2/70 py-2 pr-1.5 pl-3">
          {editing ? <Pencil className="size-4 shrink-0 text-accent" /> : <CornerUpLeft className="size-4 shrink-0 text-accent" />}
          <div className="min-w-0 flex-1 border-l-2 border-accent pl-2.5">
            <p className="text-micro font-semibold text-accent">{editing ? "Editing message" : `Replying to ${replyName}`}</p>
            <p className="truncate text-caption text-fg-2">{snippet((editing ?? replyTo)!)}</p>
          </div>
          <button type="button" aria-label={editing ? "Cancel editing" : "Cancel reply"} onClick={onCancel} className="flex size-8 shrink-0 items-center justify-center rounded-full text-fg-3 hover:bg-surface hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
      )}
      {image && !editing && (
        <div className="relative mb-2 inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt="" className="h-24 rounded-[14px] object-cover" />
          <button type="button" aria-label="Remove image" onClick={() => setImage(null)} className="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full bg-fg text-bg"><X className="size-4" /></button>
        </div>
      )}
      {recording ? (
        <div className="flex items-end gap-2">
          <VoiceRecorder
            onCancel={() => setRecording(false)}
            onRecorded={async (media) => {
              try {
                const r = await api<{ message: Message }>(`/api/conversations/${convId}/messages`, { body: { body: "", mediaId: media.id, replyToId: replyTo?.id } });
                playSound("send");
                onSent(r.message);
              } catch (e) {
                toast.error(e);
              } finally {
                setRecording(false);
              }
            }}
          />
        </div>
      ) : (
      <div className="flex items-end gap-2">
        {!editing && (
          <button type="button" aria-label="Add photo" onClick={() => file.current?.click()} disabled={progress !== null} className="mb-0.5 flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 hover:bg-surface-2">
            {progress !== null ? <Loader2 className="size-5 icon-loading" /> : <ImagePlus className="size-5" />}
          </button>
        )}
        <textarea
          ref={area}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (!editing && e.target.value.trim()) typingPing();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            } else if (e.key === "Escape" && (editing || replyTo)) {
              e.preventDefault();
              onCancel();
            } else if (e.key === "ArrowUp" && !text && !editing && !image) {
              if (onEditLast()) e.preventDefault();
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder={editing ? "Edit your message" : "Message"}
          aria-label={editing ? "Edit your message" : "Message"}
          className="max-h-40 min-h-11 flex-1 resize-none rounded-[22px] px-4 py-2.5 text-body leading-6 border border-[var(--card-edge)] bg-[var(--field-fill)] outline-none transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-fg-3 hover:border-line-strong focus:border-[color-mix(in_srgb,var(--accent)_70%,transparent)] focus:bg-surface focus:shadow-[0_0_0_3px_var(--accent-soft)]"
        />
        {editing ? (
          <button
            type="button"
            aria-label="Save edit"
            onClick={send}
            disabled={busy || !text.trim()}
            className="mb-0.5 flex size-10 shrink-0 animate-pop items-center justify-center rounded-full bg-accent-grad text-on-accent glow-accent transition hover:brightness-110 active:scale-90 disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-5 icon-loading" /> : <Check className="size-5" />}
          </button>
        ) : !text.trim() && !image && !busy ? (
          <MicButton onClick={() => setRecording(true)} />
        ) : (
          <button
            type="button"
            aria-label="Send"
            onClick={send}
            disabled={busy || (!text.trim() && !image)}
            className="mb-0.5 flex size-10 shrink-0 animate-pop items-center justify-center rounded-full bg-accent-grad text-on-accent glow-accent transition hover:brightness-110 active:scale-90 disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-5 icon-loading" /> : <Send className="size-[18px]" />}
          </button>
        )}
      </div>
      )}
      <input
        ref={file}
        type="file"
        hidden
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) {
            const m = await upload(f);
            if (m) setImage(m);
          }
        }}
      />
    </div>
  );
}
