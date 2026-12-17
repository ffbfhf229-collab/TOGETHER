"use client";

import { useState } from "react";
import Link from "next/link";
import { Info, ShieldAlert, X } from "lucide-react";
import { motion } from "motion/react";
import { Button } from "../ui/core";
import { useToast } from "../ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";

/** A message the safety check stopped (block) or let through with a heads-up (notice). */
export type SafetyHoldState = {
  tone: "block" | "notice";
  text: string;
  decisionId?: string;
  decisionType?: "contact_filter" | "safety_action";
  draft?: string;
};

/** Turns an API error from sending a message into a hold, or null when it isn't a safety decision. */
export function safetyHoldFrom(e: unknown, draft: string): SafetyHoldState | null {
  if (!(e instanceof ApiError) || e.status !== 422 || (e.code !== "contact_info" && e.code !== "unsafe_content")) return null;
  const type = e.fields?.decisionType;
  return {
    tone: "block",
    text: e.message,
    decisionId: e.fields?.decisionId,
    decisionType: type === "contact_filter" || type === "safety_action" ? type : undefined,
    draft,
  };
}

/**
 * Explains why a message was held back, keeps the user's text in the box, and lets them ask a person
 * to look at the decision when the automatic check got it wrong.
 */
export function SafetyHold({ hold, onClose }: { hold: SafetyHoldState; onClose: () => void }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const block = hold.tone === "block";
  const canAppeal = block && !!hold.decisionId && !!hold.decisionType;

  const submit = async () => {
    if (why.trim().length < 10 || busy) return;
    setBusy(true);
    try {
      await api("/api/safety/appeals", {
        body: { targetType: hold.decisionType, targetId: hold.decisionId, message: why.trim(), quotedText: hold.draft?.slice(0, 2000) },
      });
      setSent(true);
      setAsking(false);
      toast.success("Sent for review. You'll see the outcome in Trust & Safety.");
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      role={block ? "alert" : "status"}
      className={cn(
        "mb-2 rounded-[14px] px-3 py-2.5 text-caption",
        block ? "bg-danger-soft text-fg" : "bg-surface-2/70 text-fg-2",
      )}
    >
      <div className="flex items-start gap-2.5">
        {block ? <ShieldAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden /> : <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{block ? "This message wasn't sent" : "Heads-up"}</p>
          <p className="mt-0.5 text-fg-2">{hold.text}</p>
          {block && <p className="mt-1 text-fg-3">Your text is still in the box, so you can change it and try again.</p>}
          {asking && (
            <div className="mt-2 space-y-2">
              <label htmlFor="safety-appeal-why" className="block font-medium text-fg">What did the check get wrong?</label>
              <textarea
                id="safety-appeal-why"
                value={why}
                onChange={(e) => setWhy(e.target.value)}
                maxLength={1500}
                rows={2}
                className="w-full resize-none rounded-[10px] bg-surface px-3 py-2 text-callout text-fg shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent)]"
                placeholder="For example: that number is a club meeting time, not a phone number."
              />
              <p className="text-fg-3">A person on our team reviews it. Your message text is included so they can judge it.</p>
              <div className="flex gap-2">
                <Button size="sm" loading={busy} disabled={why.trim().length < 10} onClick={submit}>Send for review</Button>
                <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
              </div>
            </div>
          )}
          {!asking && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              {canAppeal && !sent && (
                <button type="button" onClick={() => setAsking(true)} className="font-semibold text-accent hover:underline">This is wrong: ask for a review</button>
              )}
              {sent && <span className="font-medium text-success">Review requested</span>}
              <Link href="/safety" className="font-medium text-fg-2 hover:text-fg hover:underline">Why we check messages</Link>
            </div>
          )}
        </div>
        <button type="button" aria-label="Dismiss" onClick={onClose} className="-mt-0.5 -mr-1 flex size-7 shrink-0 items-center justify-center rounded-full text-fg-3 hover:bg-surface hover:text-fg">
          <X className="size-4" />
        </button>
      </div>
    </motion.div>
  );
}
