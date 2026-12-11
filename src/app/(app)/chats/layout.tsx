"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { ChatList } from "@/components/chat/list";
import { cn } from "@/lib/cn";

export default function ChatsLayout({ children }: { children: React.ReactNode }) {
  const segment = useSelectedLayoutSegment();
  const open = !!segment;
  return (
    <div className="flex h-[calc(100dvh-var(--dock))] lg:h-dvh">
      <aside className={cn("w-full min-w-0 flex-col border-r border-line lg:flex lg:w-[360px] lg:shrink-0", open ? "hidden" : "flex")}>
        <ChatList activeId={segment} />
      </aside>
      <section className={cn("min-w-0 flex-1 flex-col", open ? "flex" : "hidden lg:flex")}>{children}</section>
    </div>
  );
}
