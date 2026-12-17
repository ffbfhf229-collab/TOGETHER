"use client";
import { RefreshCw, XCircle } from "lucide-react";

/** Shown inside the console frame when a page crashes while rendering. */
export default function ConsoleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card">
      <div className="error-state" role="alert">
        <XCircle size={28} />
        <b>This page could not be shown</b>
        <p>Something failed while rendering it. Nothing was changed.{error.digest ? ` Reference: ${error.digest}` : ""}</p>
        <button className="btn sm" onClick={reset}>
          <RefreshCw size={14} /> Try again
        </button>
      </div>
    </div>
  );
}
