import type { Metadata } from "next";
import { NotFoundView } from "@/components/error-view";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <NotFoundView />
    </main>
  );
}
