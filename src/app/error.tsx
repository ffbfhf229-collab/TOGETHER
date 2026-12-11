"use client";

import { ErrorView } from "@/components/error-view";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center">
      <div aria-hidden className="ambient" />
      <ErrorView error={error} retry={retry} className="glass-panel glass-strong relative rounded-[30px] py-12" />
    </main>
  );
}
