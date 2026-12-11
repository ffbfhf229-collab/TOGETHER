"use client";

import { BadgeCheck, CircleDot, FileSearch, Lock, MessageSquareReply, MessageSquareWarning, PauseCircle, PlayCircle, RotateCcw, Send, StickyNote, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";

export type VerificationEvent = { id: number; event: string; note: string; createdAt: string; internal?: boolean; actor?: string | null };

const EVENTS: Record<string, { label: string; icon: React.ReactNode; tone?: string }> = {
  submitted: { label: "Application submitted", icon: <Send /> },
  resubmitted: { label: "New documents submitted", icon: <RotateCcw /> },
  review_started: { label: "Review started", icon: <FileSearch />, tone: "text-accent" },
  checklist: { label: "Checklist updated", icon: <CircleDot /> },
  info_requested: { label: "Additional information requested", icon: <MessageSquareWarning />, tone: "text-warning" },
  info_provided: { label: "Information provided", icon: <MessageSquareReply />, tone: "text-accent" },
  approved: { label: "Verified", icon: <BadgeCheck />, tone: "text-success" },
  rejected: { label: "Rejected", icon: <XCircle />, tone: "text-danger" },
  suspended: { label: "Suspended", icon: <PauseCircle />, tone: "text-warning" },
  reinstated: { label: "Reinstated", icon: <PlayCircle />, tone: "text-success" },
  note: { label: "Internal note", icon: <StickyNote /> },
};

/** Renders "/api/media/<id>" references in notes as links (staff only see those). */
function NoteText({ text }: { text: string }) {
  const parts = text.split(/(\/api\/media\/[0-9a-f-]{36})/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\/api\/media\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" className="font-semibold text-accent underline">open document</a> : <span key={i}>{p}</span>,
      )}
    </>
  );
}

export function VerificationTimeline({ items, className }: { items: VerificationEvent[]; className?: string }) {
  if (!items.length) return <p className={cn("text-callout text-fg-3", className)}>No history yet.</p>;
  return (
    <ol className={cn("relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-line", className)}>
      {items.map((e) => {
        const meta = EVENTS[e.event] ?? { label: e.event, icon: <CircleDot /> };
        return (
          <li key={e.id} className="relative flex gap-3">
            <span className={cn("relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-fg-3 [&_svg]:size-3.5", meta.tone)}>{meta.icon}</span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="flex flex-wrap items-center gap-x-2 text-callout font-semibold">
                {meta.label}
                {e.internal && <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-fg-3 uppercase"><Lock className="size-3" />Internal</span>}
              </p>
              <p className="text-micro text-fg-3">{new Date(e.createdAt).toLocaleString()}{e.actor ? ` · ${e.actor}` : ""}</p>
              {e.note && <p className="mt-1 text-callout break-words whitespace-pre-wrap text-fg-2"><NoteText text={e.note} /></p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
