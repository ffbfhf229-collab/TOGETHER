"use client";

import { useEffect } from "react";
import { Compass, Home, RotateCcw, TriangleAlert } from "lucide-react";
import { Button, ButtonLink } from "./ui/core";
import { cn } from "@/lib/cn";

/** Something broke while rendering a page. Offers a retry and a way home. */
export function ErrorView({ error, retry, className }: { error: unknown; retry: () => void; className?: string }) {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : null;
  useEffect(() => {
    // Server errors are reported by instrumentation.ts (onRequestError); this logs the browser side.
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className={cn("mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center", className)}>
      <span className="mb-5 flex size-16 items-center justify-center rounded-[22px] bg-warning/15 text-warning">
        <TriangleAlert className="size-8" />
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-2 text-body leading-relaxed text-fg-2">
        This page couldn&apos;t load. It&apos;s not something you did. Try again, and if it keeps happening, tell us in Settings → Help.
      </p>
      {digest && <p className="mt-3 font-mono text-micro text-fg-3">Reference: {digest}</p>}
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Button onClick={() => retry()}><RotateCcw className="size-4" /> Try again</Button>
        <ButtonLink href="/" variant="secondary"><Home className="size-4" /> Go home</ButtonLink>
      </div>
    </div>
  );
}

/** A page that doesn't exist (or that you can't see). */
export function NotFoundView({ className }: { className?: string }) {
  return (
    <div className={cn("mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center", className)}>
      <span className="mb-5 flex size-16 items-center justify-center rounded-[22px] bg-accent-soft text-accent">
        <Compass className="size-8" />
      </span>
      <p className="text-caption font-semibold tracking-[0.2em] text-fg-3 uppercase">404</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="mt-2 text-body leading-relaxed text-fg-2">
        The link may be broken, or the page was removed or isn&apos;t visible to you.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <ButtonLink href="/"><Home className="size-4" /> Go home</ButtonLink>
      </div>
    </div>
  );
}
