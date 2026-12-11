"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageBody, PageHeader } from "./shell";
import { Button, Textarea } from "./ui/core";
import { Modal } from "./ui/overlay";
import { useUser } from "./providers";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/support", label: "Support" },
  { href: "/admin/users", label: "Members" },
  { href: "/admin/clubs", label: "Clubs" },
  { href: "/admin/events", label: "Venues & events" },
  { href: "/admin/posts", label: "Posts" },
  { href: "/admin/communities", label: "Communities" },
  { href: "/admin/subscriptions", label: "Subscriptions", admin: true },
  { href: "/admin/interests", label: "Interests" },
  { href: "/admin/terms", label: "Filter terms" },
  { href: "/admin/consent", label: "Age & consent" },
  { href: "/admin/audit", label: "Audit log", admin: true },
];

export function AdminPage({ title, subtitle, actions, children, width = "xl" }: { title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; width?: "md" | "lg" | "xl" }) {
  const me = useUser();
  const path = usePathname();
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} actions={actions} />
      <PageBody width={width}>
        <nav className="-mx-4 mb-6 flex gap-1 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0">
          {NAV.filter((n) => !n.admin || me.role === "admin").map((n) => {
            const active = n.href === "/admin" ? path === "/admin" : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-caption font-semibold whitespace-nowrap transition", active ? "bg-fg text-bg" : "bg-surface-2 text-fg-2 hover:text-fg")}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        {children}
      </PageBody>
    </>
  );
}

export function StatTile({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: ReactNode; href?: string; tone?: "warning" | "danger" }) {
  const body = (
    <>
      <p className="text-caption font-medium text-fg-3">{label}</p>
      <p className={cn("mt-1 text-[28px] leading-none font-semibold tabular-nums", tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-fg")}>{value}</p>
      {hint && <p className="mt-1.5 text-micro text-fg-3">{hint}</p>}
    </>
  );
  const cls = "block rounded-card border border-line bg-surface p-4 shadow-card";
  return href ? <Link href={href} className={cn(cls, "transition hover:-translate-y-0.5 hover:shadow-pop")}>{body}</Link> : <div className={cls}>{body}</div>;
}

const dayFmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** One series of daily counts: thin bars, 2px gaps, hover/focus tooltip, table view. */
export function DailyBars({ title, data }: { title: string; data: { day: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  const total = data.reduce((s, d) => s + d.n, 0);
  const last = data[data.length - 1];
  return (
    <div className="rounded-card border border-line bg-surface p-5 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-body font-semibold">{title}</h3>
        <p className="text-caption text-fg-3"><span className="text-lg font-semibold text-fg tabular-nums">{total}</span> in 14 days</p>
      </div>
      <div className="mt-6 flex h-32 items-end gap-[2px] border-b border-line" role="img" aria-label={`${title}: ${data.map((d) => `${dayFmt(d.day)} ${d.n}`).join(", ")}`}>
        {data.map((d, i) => (
          <div key={d.day} tabIndex={0} className="group relative flex h-full flex-1 items-end outline-none" aria-label={`${dayFmt(d.day)}: ${d.n}`}>
            <div className={cn("w-full rounded-t-[4px] transition-opacity", d.n ? "bg-accent group-hover:opacity-80 group-focus:opacity-80" : "h-px bg-line-strong")} style={d.n ? { height: `${Math.max(3, (d.n / max) * 100)}%` } : undefined} />
            {i === data.length - 1 && d.n > 0 && <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] font-semibold text-fg-2 tabular-nums">{d.n}</span>}
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-fg px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-bg shadow-pop group-hover:block group-focus:block">
              {dayFmt(d.day)} · {d.n}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-fg-3">
        <span>{data[0] && dayFmt(data[0].day)}</span>
        <span>{last && dayFmt(last.day)}</span>
      </div>
      <details className="mt-3 text-micro text-fg-3">
        <summary className="cursor-pointer select-none">Show as table</summary>
        <table className="mt-2 w-full tabular-nums">
          <tbody>
            {data.map((d) => <tr key={d.day} className="border-t border-line"><td className="py-1">{dayFmt(d.day)}</td><td className="py-1 text-right text-fg">{d.n}</td></tr>)}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** A small dialog asking for a reason (or any text) before an action. */
export function PromptDialog({
  open, onClose, title, label, confirmLabel = "Confirm", danger, required = true, onSubmit, children, initial = "",
}: {
  open: boolean; onClose: () => void; title: string; label: string; confirmLabel?: string; danger?: boolean; required?: boolean;
  onSubmit: (text: string) => Promise<void>; children?: ReactNode; initial?: string;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      {open && <PromptBody label={label} confirmLabel={confirmLabel} danger={danger} required={required} onSubmit={onSubmit} onClose={onClose} initial={initial}>{children}</PromptBody>}
    </Modal>
  );
}

function PromptBody({ label, confirmLabel, danger, required, onSubmit, onClose, children, initial }: { label: string; confirmLabel: string; danger?: boolean; required: boolean; onSubmit: (t: string) => Promise<void>; onClose: () => void; children?: ReactNode; initial: string }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <>
      {children}
      <Textarea label={label} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={500} className="mt-2" />
      <div className="mt-5 flex gap-3">
        <Button variant="secondary" block onClick={onClose}>Cancel</Button>
        <Button
          variant={danger ? "danger" : "primary"}
          block
          loading={busy}
          disabled={required && text.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            try {
              await onSubmit(text.trim());
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </>
  );
}

export const fmtDate = (iso: string | null | undefined, time = false) =>
  iso ? new Date(iso).toLocaleString("en-GB", time ? { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" }) : "—";

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cn("px-3 py-2.5 text-left text-micro font-semibold tracking-wide text-fg-3 uppercase", className)}>{children}</th>;
}
export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("px-3 py-2.5 align-middle", className)}>{children}</td>;
}
