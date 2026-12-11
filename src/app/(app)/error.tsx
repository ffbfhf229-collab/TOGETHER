"use client";

import { ErrorView } from "@/components/error-view";

/** Keeps the navigation visible when a page inside the app fails. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} className="py-20" />;
}
