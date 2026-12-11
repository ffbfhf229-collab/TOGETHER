"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock, Gauge, MessageCircle, Users, UserCheck, Clock3, Trophy } from "lucide-react";
import { Confirm, Modal } from "../ui/overlay";
import { Button, ButtonLink, Textarea } from "../ui/core";
import { useToast } from "../ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { dateTime } from "@/lib/format";
import { SKILL_LEVELS } from "@/lib/constants";
import type { Post } from "@/lib/types";
import type { PostCtl } from "./use-post";

export function TeamFacts({ post, dark }: { post: Post; dark?: boolean }) {
  const t = post.team;
  if (!t) return null;
  const left = t.spots !== null ? Math.max(0, t.spots - post.counts.accepted) : null;
  const facts = [
    t.activity && { icon: <Trophy />, text: t.activity },
    left !== null && { icon: <Users />, text: left === 0 ? "Team is full" : `${left} of ${t.spots} ${t.spots === 1 ? "spot" : "spots"} left` },
    (t.ageMin || t.ageMax) && { icon: <UserCheck />, text: t.ageMin && t.ageMax ? `Ages ${t.ageMin}–${t.ageMax}` : t.ageMin ? `Ages ${t.ageMin}+` : `Up to age ${t.ageMax}` },
    t.skillLevel && { icon: <Gauge />, text: SKILL_LEVELS[t.skillLevel as keyof typeof SKILL_LEVELS] ?? t.skillLevel },
    t.eventAt && { icon: <CalendarClock />, text: dateTime(t.eventAt) },
    t.scheduleText && { icon: <Clock3 />, text: t.scheduleText },
  ].filter(Boolean) as { icon: React.ReactNode; text: string }[];
  return (
    <div className="flex flex-wrap gap-1.5">
      {facts.map((f) => (
        <span key={f.text} className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-micro font-semibold [&_svg]:size-3.5", dark ? "bg-white/15 text-white backdrop-blur" : "bg-surface-2 text-fg-2")}>
          {f.icon}
          {f.text}
        </span>
      ))}
    </div>
  );
}

/** Apply / status / manage button for team posts. */
export function TeamAction({ ctl, dark }: { ctl: PostCtl; dark?: boolean }) {
  const { post, setPost } = ctl;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  if (!post.team) return null;
  const leave = async () => {
    if (!post.viewer.applicationId) return;
    setBusy(true);
    try {
      await api(`/api/applications/${post.viewer.applicationId}`, { method: "PATCH", body: { action: "withdraw" } });
      setPost((p) => ({
        ...p,
        conversationId: null,
        viewer: { ...p.viewer, application: "withdrawn", canApply: p.status === "active" },
        counts: { ...p.counts, accepted: Math.max(0, p.counts.accepted - 1) },
      }));
      setLeaving(false);
      toast.info("You left. The host was told and your spot is open again.");
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const v = post.viewer;
  const full = post.team.spots !== null && post.counts.accepted >= post.team.spots;
  const muted = cn("inline-flex h-10 items-center rounded-xl px-3.5 text-caption font-semibold", dark ? "bg-white/15 text-white" : "bg-surface-2 text-fg-2");

  let action: React.ReactNode;
  if (v.isAuthor) {
    action = (
      <ButtonLink href={`/post/${post.id}#applications`} size="sm" variant={dark ? "inverted" : "soft"}>
        Applications{post.counts.applications ? ` (${post.counts.applications})` : ""}
      </ButtonLink>
    );
  } else if (v.application === "accepted") {
    action = (
      <span className="flex items-center gap-1.5">
        {post.conversationId ? (
          <ButtonLink href={`/chats/${post.conversationId}`} size="sm" variant={dark ? "inverted" : "primary"}><MessageCircle className="size-4" /> Team chat</ButtonLink>
        ) : (
          <span className={muted}>You&apos;re in</span>
        )}
        {v.applicationId && (
          <Button size="sm" variant="ghost" className={dark ? "text-white/80 hover:bg-white/10 hover:text-white" : undefined} onClick={() => setLeaving(true)}>
            Leave
          </Button>
        )}
      </span>
    );
  } else if (v.application === "pending") {
    action = (
      <span className="flex items-center gap-2">
        <span className={muted}>Applied · waiting</span>
        {v.applicationId && (
          <Button
            size="sm"
            variant="ghost"
            className={dark ? "text-white/80 hover:bg-white/10 hover:text-white" : undefined}
            onClick={async () => {
              try {
                await api(`/api/applications/${v.applicationId}`, { method: "PATCH", body: { action: "withdraw" } });
                setPost((p) => ({ ...p, viewer: { ...p.viewer, application: "withdrawn" }, counts: { ...p.counts, applications: Math.max(0, p.counts.applications - 1) } }));
                toast.info("Application withdrawn");
              } catch (e) {
                toast.error(e);
              }
            }}
          >
            Withdraw
          </Button>
        )}
      </span>
    );
  } else if (v.application === "declined") {
    action = <span className={muted}>Not selected this time</span>;
  } else if (v.application === "withdrawn" && v.canApply) {
    action = <Button size="sm" variant={dark ? "inverted" : "secondary"} onClick={() => setOpen(true)}>Apply again</Button>;
  } else if (v.application === "withdrawn") {
    action = <span className={muted}>You withdrew</span>;
  } else if (v.canApply) {
    action = <Button size="sm" variant={dark ? "inverted" : "primary"} onClick={() => setOpen(true)}>Apply to join</Button>;
  } else if (post.status === "closed") {
    action = <span className={muted}>Closed</span>;
  } else if (full) {
    action = <span className={muted}>Team is full</span>;
  } else {
    action = <span className={muted}>Not open to your age group</span>;
  }

  return (
    <>
      {action}
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        onConfirm={leave}
        loading={busy}
        danger
        title="Leave this activity?"
        text={<>You&apos;ll leave the team chat and your spot opens for someone else. <strong className="text-fg">{post.author.nickname}</strong> will be told. You can apply again later.</>}
        confirmLabel="Leave"
      />
      <Modal open={open} onClose={() => setOpen(false)} title="Apply to join" size="sm">
        <p className="mb-4 text-callout text-fg-2">
          <strong className="text-fg">{post.author.nickname}</strong> will see your profile and this message. If they accept, you&apos;ll join the team chat.
        </p>
        <Textarea label="Message" optional value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={500} counter rows={4} placeholder="Hi! I play on weekends, mostly as a defender…" />
        <Button
          block
          size="lg"
          className="mt-5"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api<{ id: string }>(`/api/posts/${post.id}/applications`, { body: { message: msg } });
              setPost((p) => ({ ...p, viewer: { ...p.viewer, application: "pending", applicationId: r.id, canApply: false }, counts: { ...p.counts, applications: p.counts.applications + 1 } }));
              setOpen(false);
              toast.success("Application sent");
            } catch (e) {
              toast.error(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Send application
        </Button>
        <p className="mt-3 text-center text-micro text-fg-3">
          Never share your address or phone number in public. <Link href="/legal/guidelines" className="text-accent">Safety tips</Link>
        </p>
      </Modal>
    </>
  );
}
