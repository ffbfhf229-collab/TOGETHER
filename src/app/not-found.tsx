import type { Metadata } from "next";
import { NotFoundView } from "@/components/error-view";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="relative flex min-h-dvh items-center justify-center px-4">
      <div aria-hidden className="ambient" />
      <NotFoundView className="glass-panel glass-strong relative rounded-[30px] py-12" />
    </main>
  );
}
