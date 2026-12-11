"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { ChevronDown, ChevronLeft, Hash, Megaphone, Volume2 } from "lucide-react";
import { ButtonLink, Empty, IconButton, Spinner } from "@/components/ui/core";
import { Menu } from "@/components/ui/overlay";
import { ChatThread, type ConversationDetail } from "@/components/chat/thread";
import { VoiceRoom } from "@/components/voice-room";
import { cn } from "@/lib/cn";
import type { Channel } from "@/lib/types";
import type { CommunityResponse } from "../../types";

const icon = (k: Channel["kind"], cls = "size-[18px]") => (k === "voice" ? <Volume2 className={cls} /> : k === "announcements" ? <Megaphone className={cls} /> : <Hash className={cls} />);

export function ChannelScreen({ slug, channelId }: { slug: string; channelId: string }) {
  const router = useRouter();
  const { data, error, isLoading } = useSWR<CommunityResponse>(`/api/communities/${slug}`, { refreshInterval: 30_000 });
  const channel = data?.channels.find((c) => c.id === channelId) ?? null;
  return (
    <div className="flex h-[calc(100dvh-var(--dock))] lg:h-dvh">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface/60 md:flex">
        <Link href={`/communities/${slug}`} className="flex h-16 items-center gap-2 border-b border-line px-4 font-semibold hover:bg-surface-2/60">
          <ChevronLeft className="size-5 text-fg-3" />
          <span className="truncate">{data?.community.name ?? "Community"}</span>
        </Link>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2 scrollbar-thin">
          {data?.channels.map((c) => (
            <Link key={c.id} href={`/communities/${slug}/c/${c.id}`} className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-body transition", c.id === channelId ? "bg-surface-2 font-semibold text-fg" : "text-fg-2 hover:bg-surface-2/60")}>
              <span className="text-fg-3">{icon(c.kind)}</span>
              <span className="flex-1 truncate">{c.name}</span>
              {c.kind === "voice" && c.voiceCount > 0 && <span className="text-micro text-success">{c.voiceCount}</span>}
              {c.unread > 0 && c.id !== channelId && <span className="size-2 rounded-full bg-accent" />}
            </Link>
          ))}
        </nav>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="glass flex h-16 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
          <IconButton label="Back" className="md:hidden" onClick={() => router.push(`/communities/${slug}`)}><ChevronLeft /></IconButton>
          {channel ? (
            <Menu
              align="start"
              className="min-w-0 flex-1 md:pointer-events-none"
              trigger={(p) => (
                <button {...p} type="button" className="flex min-w-0 items-center gap-2 text-left">
                  <span className="text-fg-3">{icon(channel.kind, "size-5")}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 truncate font-semibold">{channel.name}<ChevronDown className="size-4 text-fg-3 md:hidden" /></span>
                    {channel.topic && <span className="block truncate text-micro text-fg-3">{channel.topic}</span>}
                  </span>
                </button>
              )}
              items={(data?.channels ?? []).map((c) => ({ label: c.name, icon: icon(c.kind), onSelect: () => router.push(`/communities/${slug}/c/${c.id}`) }))}
            />
          ) : (
            <span className="flex-1 font-semibold">Channel</span>
          )}
        </header>
        {isLoading ? (
          <div className="flex flex-1 items-center justify-center"><Spinner /></div>
        ) : error || !data || !channel ? (
          <Empty icon={<Hash />} title="Channel not available" text="It may have been deleted, or the community is private." action={<ButtonLink href={`/communities/${slug}`} variant="soft">Back to the community</ButtonLink>} className="flex-1 justify-center" />
        ) : channel.kind === "voice" ? (
          <VoiceRoom key={channel.id} channelId={channel.id} name={channel.name} member={data.community.myStatus === "active"} />
        ) : channel.conversationId ? (
          <TextChannel conversationId={channel.conversationId} slug={slug} member={data.community.myStatus === "active"} />
        ) : null}
      </section>
    </div>
  );
}

function TextChannel({ conversationId, slug, member }: { conversationId: string; slug: string; member: boolean }) {
  const { data, error, isLoading } = useSWR<{ conversation: ConversationDetail }>(`/api/conversations/${conversationId}`);
  if (isLoading) return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  if (error || !data) return <Empty icon={<Hash />} title="Can't open this channel" text={error?.message} action={!member ? <ButtonLink href={`/communities/${slug}`}>Join the community</ButtonLink> : undefined} className="flex-1 justify-center" />;
  return (
    <>
      <ChatThread key={conversationId} conv={data.conversation} />
      {!member && (
        <div className="shrink-0 border-t border-line p-3 text-center">
          <ButtonLink href={`/communities/${slug}`} size="sm">Join to take part</ButtonLink>
        </div>
      )}
    </>
  );
}
