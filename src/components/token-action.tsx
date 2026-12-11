"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { AuthFrame } from "./auth-frame";
import { Button, ButtonLink, Notice, Spinner } from "./ui/core";
import { api, errorMessage } from "@/lib/client";

/** Confirms a one-time e-mail token (verification, guardian consent). */
export function TokenAction({
  token, endpoint, title, intro, confirmLabel = "Confirm", doneTitle, doneText, cta, manual,
}: {
  token: string; endpoint: string; title: string; intro?: ReactNode; confirmLabel?: string; doneTitle: string; doneText: string; cta?: { label: string; href: string }; manual?: boolean;
}) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">(manual ? "idle" : "busy");
  const [error, setError] = useState("");
  const ran = useRef(false);
  const run = async () => {
    setState("busy");
    try {
      await api(endpoint, { body: { token } });
      setState("done");
    } catch (e) {
      setError(errorMessage(e));
      setState("error");
    }
  };
  useEffect(() => {
    if (!manual && token && !ran.current) {
      ran.current = true;
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!token) {
    return (
      <AuthFrame title={title}>
        <Notice tone="danger">This link is incomplete. Open it from the e-mail again.</Notice>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title={state === "done" ? doneTitle : title}>
      {state === "done" ? (
        <div className="space-y-6">
          <Notice tone="success" icon={<CheckCircle2 />}>{doneText}</Notice>
          {cta && <ButtonLink href={cta.href} size="lg" block>{cta.label}</ButtonLink>}
        </div>
      ) : state === "error" ? (
        <Notice tone="danger">{error}</Notice>
      ) : manual ? (
        <div className="space-y-6">
          <div className="text-body leading-relaxed text-fg-2">{intro}</div>
          <Button size="lg" block loading={state === "busy"} onClick={run}>{confirmLabel}</Button>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-fg-2"><Spinner /> Confirming…</div>
      )}
    </AuthFrame>
  );
}
