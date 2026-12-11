"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EyeOff, Flag, Link2, MoreHorizontal, Pin, SquareArrowOutUpRight, Tag, ThumbsDown, ThumbsUp, Trash2, UserMinus, UserPlus, UserRoundX } from "lucide-react";
import { useUser } from "../providers";
import { api } from "@/lib/client";
import { hasProfileExtras } from "@/lib/constants";
import { Confirm, Menu } from "../ui/overlay";
import { useToast } from "../ui/toast";
import { ReportDialog, type ReportTarget } from "../report";
import { cn } from "@/lib/cn";
import type { PostCtl } from "./use-post";

export function PostMenu({ ctl, side = "bottom", dark, onDetail, className }: { ctl: PostCtl; side?: "top" | "bottom"; dark?: boolean; onDetail?: boolean; className?: string }) {
  const { post } = ctl;
  const router = useRouter();
  const toast = useToast();
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const me = useUser();
  const mine = post.viewer.isAuthor;
  return (
    <>
      <Menu
        side={side}
        className={className}
        trigger={(p) => (
          <button
            {...p}
            type="button"
            aria-label="More options"
            className={cn("flex items-center justify-center rounded-full transition", dark ? "size-11 bg-black/25 text-white backdrop-blur hover:bg-black/40" : "size-9 text-fg-3 hover:bg-surface-2 hover:text-fg")}
          >
            <MoreHorizontal className="size-5" />
          </button>
        )}
        items={[
          {
            label: "Copy link",
            icon: <Link2 />,
            onSelect: async () => {
              try {
                await navigator.clipboard.writeText(`${window.location.origin}/post/${post.id}`);
                toast.success("Link copied");
              } catch {
                toast.error("Couldn't copy the link.");
              }
            },
          },
          { label: "Open post", icon: <SquareArrowOutUpRight />, onSelect: () => router.push(`/post/${post.id}`), hidden: onDetail },
          {
            label: post.viewer.followingAuthor ? `Unfollow ${post.author.nickname}` : `Follow ${post.author.nickname}`,
            icon: post.viewer.followingAuthor ? <UserMinus /> : <UserPlus />,
            onSelect: ctl.toggleFollow,
            hidden: mine,
          },
          {
            label: "Pin to profile",
            icon: <Pin />,
            hidden: !mine || !hasProfileExtras(me.plan) || post.visibility !== "everyone",
            onSelect: async () => {
              try {
                await api("/api/profile/me", { method: "PATCH", body: { pinnedPostId: post.id } });
                toast.success("Pinned to your profile");
              } catch (e) {
                toast.error(e);
              }
            },
          },
          { label: "Show me more like this", icon: <ThumbsUp />, onSelect: () => ctl.feedback("more_like_this"), hidden: mine },
          { label: "Not interested", icon: <ThumbsDown />, onSelect: () => ctl.feedback("not_interested"), hidden: mine },
          { label: `Hide posts about ${post.category?.name ?? ""}`, icon: <Tag />, onSelect: () => ctl.feedback("hide_category"), hidden: mine || !post.category },
          { label: `Show less from ${post.author.nickname}`, icon: <UserRoundX />, onSelect: () => ctl.feedback("less_from_author"), hidden: mine },
          { label: "Hide this post", icon: <EyeOff />, onSelect: ctl.hide, hidden: mine },
          { label: "Report post", icon: <Flag />, onSelect: () => setReport({ type: "post", id: post.id, label: `${post.author.nickname}'s post` }), danger: true, hidden: mine },
          { label: "Delete post", icon: <Trash2 />, onSelect: () => setConfirm(true), danger: true, hidden: !mine },
        ]}
      />
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this post?"
        text="It disappears for everyone, including its comments. Posts you delete still count towards this week's limit."
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await ctl.remove();
            setConfirm(false);
          } catch (e) {
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
