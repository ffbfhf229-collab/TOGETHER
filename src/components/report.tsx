"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import { Modal } from "./ui/overlay";
import { Button, Notice, Textarea } from "./ui/core";
import { useToast } from "./ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { REPORT_REASONS } from "@/lib/constants";

export type ReportTarget = { type: "user" | "post" | "comment" | "message" | "club" | "community" | "event"; id: string; label?: string };

/** Report anything. Rendered closed when target is null. */
export function ReportDialog({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  return (
    <Modal open={!!target} onClose={onClose} title="Report" size="md">
      {target && <ReportForm key={`${target.type}:${target.id}`} target={target} onDone={onClose} />}
    </Modal>
  );
}

function ReportForm({ target, onDone }: { target: ReportTarget; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const urgent = reason === "child_safety" || reason === "self_harm" || reason === "adult_contacting_minor" || reason === "violence";
  return (
    <div className="space-y-4">
      <p className="text-callout text-fg-2">
        Why are you reporting {target.label ? <strong className="text-fg">{target.label}</strong> : `this ${target.type}`}? The person won&apos;t know who reported them.
      </p>
      <div className="grid gap-1.5">
        {Object.entries(REPORT_REASONS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setReason(id)}
            className={cn("flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-callout font-medium transition", reason === id ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2")}
          >
            <span className={cn("size-4 shrink-0 rounded-full border-2", reason === id ? "border-accent bg-accent shadow-[inset_0_0_0_2px_var(--surface)]" : "border-line-strong")} />
            {label}
          </button>
        ))}
      </div>
      {urgent && (
        <Notice tone="danger">If someone is in immediate danger, call the emergency number <strong>112</strong> (EU) right away. We review these reports first.</Notice>
      )}
      <Textarea label="Details" optional value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} counter rows={3} placeholder="Anything that helps our team understand what happened" />
      <Button
        block
        size="lg"
        variant="danger"
        disabled={!reason}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api("/api/reports", { body: { targetType: target.type, targetId: target.id, reason, details } });
            toast.success("Thanks. Our team will review your report.");
            onDone();
          } catch (e) {
            toast.error(e);
            setBusy(false);
          }
        }}
      >
        <Flag className="size-4" /> Send report
      </Button>
    </div>
  );
}
