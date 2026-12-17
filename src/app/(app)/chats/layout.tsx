"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { ChatList } from "@/components/chat/list";
import { cn } from "@/lib/cn";

export default function ChatsLayout({ children }: { children: React.ReactNode }) {
  const segment = useSelectedLayoutSegment();
  const open = !!segment;
  return (
    <div className="chat-workspace flex h-[var(--view)] lg:gap-4 lg:px-5 lg:pb-5">
      <aside className={cn("chat-list-panel w-full min-w-0 flex-col lg:flex lg:w-[360px] lg:shrink-0 lg:overflow-hidden lg:rounded-[var(--radius-card)] lg:border lg:border-[var(--card-edge)] lg:shadow-[inset_0_1px_0_var(--card-hi),var(--shadow-card)] lg:[background:var(--card-sheen),var(--card-fill)]", open ? "hidden" : "flex")}>
        <ChatList activeId={segment} />
      </aside>
      <section className={cn("min-w-0 flex-1 flex-col lg:overflow-hidden lg:rounded-[var(--radius-card)] lg:border lg:border-[var(--card-edge)] lg:shadow-[inset_0_1px_0_var(--card-hi),var(--shadow-card)] lg:[background:var(--card-sheen),var(--card-fill)]", open ? "flex" : "hidden lg:flex")}>{children}</section>
    </div>
  );
}
