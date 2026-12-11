"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { CheckCircle2, Clock } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { ButtonLink, Card, Spinner } from "@/components/ui/core";
import { useMe } from "@/components/providers";
import { api } from "@/lib/client";

type Result = { status?: string; paymentStatus?: string; mode?: string };

export function PremiumSuccess({ sessionId }: { sessionId: string | null }) {
  const { refresh } = useMe();
  const [state, setState] = useState<"loading" | "done" | "pending" | "error">(sessionId ? "loading" : "done");
  const [message, setMessage] = useState<string | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (!sessionId || once.current) return;
    once.current = true;
    api<Result>("/api/billing/sync", { body: { sessionId } })
      .then((r) => {
        setState(r.status === "complete" && r.paymentStatus !== "unpaid" ? "done" : "pending");
        refresh();
      })
      .catch((e) => {
        setMessage((e as Error).message);
        setState("error");
      });
  }, [sessionId, refresh]);
  return (
    <>
      <PageHeader title="Payment" />
      <PageBody width="sm">
        <Card className="p-8 text-center">
          {state === "loading" ? (
            <div className="flex flex-col items-center gap-3 py-6"><Spinner /><p className="text-fg-2">Confirming your payment…</p></div>
          ) : state === "done" ? (
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
              <CheckCircle2 className="mx-auto size-16 text-success" />
              <h2 className="mt-4 text-2xl font-semibold">Thank you!</h2>
              <p className="mt-2 text-fg-2">Your subscription is active. A receipt is on its way to your inbox.</p>
            </motion.div>
          ) : state === "pending" ? (
            <>
              <Clock className="mx-auto size-16 text-warning" />
              <h2 className="mt-4 text-2xl font-semibold">Payment processing</h2>
              <p className="mt-2 text-fg-2">Your bank is still confirming the payment. Your plan switches on automatically once it&apos;s done.</p>
            </>
          ) : (
            <>
              <Clock className="mx-auto size-16 text-warning" />
              <h2 className="mt-4 text-2xl font-semibold">We couldn&apos;t confirm it yet</h2>
              <p className="mt-2 text-fg-2">{message ?? "Please check Settings → Subscription in a minute."} You won&apos;t be charged twice.</p>
            </>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <ButtonLink href="/home">Go to feed</ButtonLink>
            <ButtonLink href="/settings?tab=subscription" variant="secondary">Subscription</ButtonLink>
          </div>
        </Card>
      </PageBody>
    </>
  );
}
