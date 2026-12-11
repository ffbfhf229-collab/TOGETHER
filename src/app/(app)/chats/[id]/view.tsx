"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { Archive, ArchiveRestore, Bell, BellOff, Check, ChevronLeft, EyeOff, Pin, PinOff, Flag, Globe2, LogOut, MoreVertical, Pencil, Phone, ShieldBan, SquareArrowOutUpRight, UserPlus, UserRound, Users, MessageCircleOff, Video, X } from "lucide-react";
import { ChatThread, type ConversationDetail } from "@/components/chat/thread";
import { FriendPicker } from "@/components/chat/new-group";
import { Avatar, Badge, Button, ButtonLink, Empty, ErrorState, IconButton, Input, PlanBadge, Spinner } from "@/components/ui/core";
import { Confirm, Menu, Modal } from "@/components/ui/overlay";
import { ReportDialog, type ReportTarget } from "@/components/report";
import { useToast } from "@/components/ui/toast";
import { useUser } from "@/components/providers";
import { api, ApiError } from "@/lib/client";
import { timeAgo } from "@/lib/format";
import { useRealtime } from "@/lib/realtime";
import { useCall } from "@/components/call/provider";
import type { PlanetMatch } from "@/lib/types";

export function ConversationView({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useSWR<{ conversation: ConversationDetail }>(`/api/conversations/${id}`);
  if (isLoading) return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  if (error) {
    return error instanceof ApiError && (error.status === 403 || error.status === 404) ? (
      <Empty icon={<MessageCircleOff />} title="Chat not available" text="You're not part of this conversation, or it was closed." action={<ButtonLink href="/chats" variant="soft">All chats</ButtonLink>} className="flex-1 justify-center" />
    ) : (
      <ErrorState error={error} retry={() => mutate()} />
    );
  }
  if (!data) return null;
  return <Conversation key={id} conv={data.conversation} reload={() => mutate()} />;
}

function Conversation({ conv, reload }: { conv: ConversationDetail; reload: () => void }) {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const { mutate } = useSWRConfig();
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [confirm, setConfirm] = useState<null | "block" | "leave">(null);
  const [members, setMembers] = useState(false);
  const [add, setAdd] = useState(false);
  const [rename, setRename] = useState(false);
  const [busy, setBusy] = useState(false);
  const owner = conv.kind === "group" && (conv.myRole === "owner" || conv.myRole === "admin");
  const call = useCall();
  const oneToOne = (conv.kind === "direct" || conv.kind === "intro") && !!conv.other;
  const subtitle = !conv.canSend
    ? conv.reason
    : conv.kind === "intro"
      ? "Planet match · intro chat"
      : conv.presence
        ? conv.presence.online ? "Online" : conv.presence.lastActiveAt ? `Active ${timeAgo(conv.presence.lastActiveAt)}` : "Offline"
        : "Tap to view profile";

  const patch = async (body: Record<string, unknown>, msg?: string) => {
    try {
      await api(`/api/conversations/${conv.id}`, { method: "PATCH", body });
      if (msg) toast.success(msg);
      reload();
      mutate("/api/conversations");
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <>
      <header className="glass flex h-16 shrink-0 items-center gap-3 border-b border-line px-2 sm:px-4">
        <IconButton label="Back" className="lg:hidden" onClick={() => router.push("/chats")}><ChevronLeft /></IconButton>
        {oneToOne && conv.other ? (
          <Link href={`/u/${conv.other.nickname}`} className="flex min-w-0 flex-1 items-center gap-3">
            <span className="relative">
              <Avatar src={conv.other.avatarUrl} name={conv.other.nickname} size={40} />
              {conv.presence?.online && <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-surface bg-success" aria-label="Online" />}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 truncate font-semibold">{conv.other.nickname}<PlanBadge plan={conv.other.plan} /></span>
              <span className={`block truncate text-micro ${conv.presence?.online && conv.canSend && conv.kind === "direct" ? "text-success" : "text-fg-3"}`}>{subtitle}</span>
            </span>
          </Link>
        ) : (
          <button type="button" onClick={() => setMembers(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Users className="size-5" /></span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{conv.title}</span>
              <span className="block truncate text-micro text-fg-3">{conv.members.length} {conv.members.length === 1 ? "member" : "members"}{conv.postId ? " · team chat" : ""}</span>
            </span>
          </button>
        )}
        {conv.muted && <BellOff className="size-4 text-fg-3" />}
        {conv.canCall && (
          <>
            <IconButton label="Voice call" onClick={() => void call.start(conv.id, "audio")} disabled={call.inCall}><Phone /></IconButton>
            <IconButton label="Video call" onClick={() => void call.start(conv.id, "video")} disabled={call.inCall}><Video /></IconButton>
          </>
        )}
        <Menu
          trigger={(p) => <IconButton {...p} label="Chat options"><MoreVertical /></IconButton>}
          items={[
            { label: "View profile", icon: <UserRound />, onSelect: () => router.push(`/u/${conv.other?.nickname}`), hidden: !oneToOne },
            { label: "Members", icon: <Users />, onSelect: () => setMembers(true), hidden: conv.kind !== "group" },
            { label: "Add people", icon: <UserPlus />, onSelect: () => setAdd(true), hidden: !owner },
            { label: "Rename group", icon: <Pencil />, onSelect: () => setRename(true), hidden: !owner },
            { label: "Open team post", icon: <SquareArrowOutUpRight />, onSelect: () => router.push(`/post/${conv.postId}`), hidden: !conv.postId },
            { label: conv.muted ? "Unmute notifications" : "Mute notifications", icon: conv.muted ? <Bell /> : <BellOff />, onSelect: () => patch({ muted: !conv.muted }, conv.muted ? "Notifications on" : "Muted") },
            { label: conv.pinned ? "Unpin chat" : "Pin chat", icon: conv.pinned ? <PinOff /> : <Pin />, onSelect: () => patch({ pinned: !conv.pinned }, conv.pinned ? "Unpinned" : "Pinned to the top"), hidden: conv.kind === "channel" },
            { label: conv.archived ? "Unarchive chat" : "Archive chat", icon: conv.archived ? <ArchiveRestore /> : <Archive />, onSelect: () => patch({ archived: !conv.archived }, conv.archived ? "Back in your chats" : "Archived"), hidden: conv.kind === "channel" },
            { label: "Hide chat", icon: <EyeOff />, onSelect: async () => { await patch({ hidden: true }); router.push("/chats"); }, hidden: conv.kind !== "direct" },
            { label: `Report ${conv.other?.nickname ?? ""}`, icon: <Flag />, onSelect: () => conv.other && setReport({ type: "user", id: conv.other.id, label: conv.other.nickname }), danger: true, hidden: !oneToOne },
            { label: "Block", icon: <ShieldBan />, onSelect: () => setConfirm("block"), danger: true, hidden: !oneToOne },
            { label: "Leave group", icon: <LogOut />, onSelect: () => setConfirm("leave"), danger: true, hidden: conv.kind !== "group" },
          ]}
        />
      </header>
      {conv.kind === "intro" && conv.matchId && <IntroBar matchId={conv.matchId} closed={!!conv.closed} onChanged={(to) => (to && to !== conv.id ? router.push(`/chats/${to}`) : reload())} />}
      <ChatThread conv={conv} />

      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={confirm === "block"}
        onClose={() => setConfirm(null)}
        title={`Block ${conv.other?.nickname ?? ""}?`}
        text="They won't be able to message you, see your profile or find you. You'll also stop being friends. You can unblock them in Settings."
        confirmLabel="Block"
        danger
        loading={busy}
        onConfirm={async () => {
          if (!conv.other) return;
          setBusy(true);
          try {
            await api(`/api/members/${conv.other.id}/block`, { method: "POST" });
            toast.success(`${conv.other.nickname} is blocked`);
            setConfirm(null);
            reload();
            mutate("/api/conversations");
          } catch (e) {
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      />
      <Confirm
        open={confirm === "leave"}
        onClose={() => setConfirm(null)}
        title="Leave this group?"
        text="You won't get new messages. Someone has to add you again to rejoin."
        confirmLabel="Leave"
        danger
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/api/conversations/${conv.id}/members`, { method: "DELETE" });
            mutate("/api/conversations");
            router.push("/chats");
          } catch (e) {
            toast.error(e);
            setBusy(false);
          }
        }}
      />
      <Modal open={members} onClose={() => setMembers(false)} title={`Members · ${conv.members.length}`} size="sm">
        <ul className="space-y-1">
          {conv.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 rounded-2xl px-1 py-1.5">
              <Link href={`/u/${m.nickname}`}><Avatar src={m.avatarUrl} name={m.nickname} size={40} /></Link>
              <Link href={`/u/${m.nickname}`} className="flex-1 font-semibold hover:underline">{m.nickname}{m.id === me.id && <span className="font-normal text-fg-3"> (you)</span>}</Link>
              {m.role === "owner" && <Badge tone="accent">Owner</Badge>}
              {owner && m.id !== me.id && m.role !== "owner" && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await api(`/api/conversations/${conv.id}/members?user=${m.id}`, { method: "DELETE" });
                      reload();
                    } catch (e) {
                      toast.error(e);
                    }
                  }}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
        {owner && <Button block variant="soft" className="mt-4" onClick={() => { setMembers(false); setAdd(true); }}><UserPlus className="size-4" /> Add people</Button>}
      </Modal>
      <Modal open={add} onClose={() => setAdd(false)} title="Add people" size="md">
        {add && <AddPeople conv={conv} onDone={() => { setAdd(false); reload(); }} />}
      </Modal>
      <Modal open={rename} onClose={() => setRename(false)} title="Rename group" size="sm">
        {rename && <Rename conv={conv} onSave={async (title) => { await patch({ title }, "Group renamed"); setRename(false); }} />}
      </Modal>
    </>
  );
}

/** Accept/decline bar for a Planet intro chat. */
function IntroBar({ matchId, closed, onChanged }: { matchId: string; closed: boolean; onChanged: (conversationId?: string | null) => void }) {
  const toast = useToast();
  const { mutate: global } = useSWRConfig();
  const { data, mutate } = useSWR<{ match: PlanetMatch }>(`/api/planet/matches/${matchId}`);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  useRealtime("planet", (d: { matchId?: string }) => d.matchId === matchId && void mutate());
  const m = data?.match;
  if (!m || closed || m.status !== "open") return null;
  const decide = async (decision: "accept" | "decline") => {
    setBusy(decision);
    try {
      const r = await api<{ match: PlanetMatch; conversationId: string | null }>(`/api/planet/matches/${matchId}`, { method: "PATCH", body: { decision } });
      await mutate({ match: r.match }, { revalidate: false });
      global("/api/conversations");
      if (r.match.status === "friends") toast.success(`You and ${m.other.nickname} are friends now!`);
      onChanged(r.conversationId);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-soft px-4 py-2.5">
      <Globe2 className="size-5 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-[13.5px] text-fg-2">
        {m.myDecision === "accepted" ? `Waiting for ${m.other.nickname} to accept…` : m.theirDecision === "accepted" ? `${m.other.nickname} wants to be friends!` : "Planet match — become friends if you both accept."}
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" loading={busy === "decline"} disabled={!!busy} onClick={() => decide("decline")}><X className="size-4" /> Decline</Button>
        <Button size="sm" loading={busy === "accept"} disabled={!!busy || m.myDecision === "accepted"} onClick={() => decide("accept")}><Check className="size-4" /> {m.myDecision === "accepted" ? "Accepted" : "Accept Friend"}</Button>
      </div>
    </div>
  );
}

function AddPeople({ conv, onDone }: { conv: ConversationDetail; onDone: () => void }) {
  const toast = useToast();
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <FriendPicker exclude={conv.members.map((m) => m.id)} selected={ids} onChange={setIds} />
      <Button
        block
        size="lg"
        loading={busy}
        disabled={!ids.length}
        onClick={async () => {
          setBusy(true);
          try {
            await api(`/api/conversations/${conv.id}/members`, { body: { userIds: ids } });
            toast.success("Added");
            onDone();
          } catch (e) {
            toast.error(e);
            setBusy(false);
          }
        }}
      >
        Add {ids.length || ""}
      </Button>
    </div>
  );
}

function Rename({ conv, onSave }: { conv: ConversationDetail; onSave: (t: string) => Promise<void> }) {
  const [title, setTitle] = useState(conv.title);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <Input label="Group name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
      <Button block loading={busy} disabled={!title.trim()} onClick={async () => { setBusy(true); await onSave(title.trim()); setBusy(false); }}>Save</Button>
    </div>
  );
}
