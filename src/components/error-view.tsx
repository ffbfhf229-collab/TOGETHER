"use client";

import { useEffect } from "react";
import { BACK_PATH, FRONT_PATH, MARK_VIEWBOX } from "@/lib/brand-mark.mjs";
import { Button, ButtonLink } from "./ui/core";
import { cn } from "@/lib/cn";

/** The ring with its two halves pulled apart: something that belongs together isn't. */
function OpenRing() {
  return (
    <svg viewBox={MARK_VIEWBOX} className="mb-8 size-24 overflow-visible" aria-hidden>
      <path d={BACK_PATH} fill="var(--mark-back)" style={{ transform: "translate(9%, 11%) rotate(9deg)", transformBox: "fill-box", transformOrigin: "center" }} />
      <path d={FRONT_PATH} fill="var(--mark-front)" style={{ transform: "translate(-7%, -8%) rotate(-7deg)", transformBox: "fill-box", transformOrigin: "center" }} />
    </svg>
  );
}

/** Something broke while rendering a page. Offers a retry and a way home. */
export function ErrorView({ error, retry, className }: { error: unknown; retry: () => void; className?: string }) {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : null;
  useEffect(() => {
    // Server errors are reported by instrumentation.ts (onRequestError); this logs the browser side.
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className={cn("mx-auto w-full max-w-lg px-6 py-16", className)}>
      <OpenRing />
      <h1 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">Something went wrong</h1>
      <p className="mt-3 text-body text-fg-2">This page couldn&apos;t load. It&apos;s not something you did. Try again, and if it keeps happening, tell us in the Feedback Center.</p>
      {digest && <p className="mt-3 font-mono text-micro text-fg-3">Reference: {digest}</p>}
      <div className="mt-7 flex flex-wrap gap-2.5">
        <Button onClick={() => retry()}>Try again</Button>
        <ButtonLink href="/" variant="ghost">Go home</ButtonLink>
      </div>
    </div>
  );
}

/** A page that doesn't exist (or that you can't see). */
export function NotFoundView({ className }: { className?: string }) {
  return (
    <div className={cn("mx-auto w-full max-w-lg px-6 py-16", className)}>
      <OpenRing />
      <h1 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">This page doesn&apos;t exist</h1>
      <p className="mt-3 text-body text-fg-2">The link may be broken, or the page was removed or isn&apos;t visible to you.</p>
      <div className="mt-7"><ButtonLink href="/">Go home</ButtonLink></div>
    </div>
  );
}
