"use client";
import { useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { ago } from "@/lib/client";
import { useToast } from "./ui";

/** The filter row above a page's charts: range picker on the left, refresh on the right. */
export function Toolbar({ children, updatedAt, onRefresh, refreshLabel = "Refresh" }: { children?: ReactNode; updatedAt?: string | null; onRefresh?: () => Promise<unknown> | void; refreshLabel?: string }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <div className="toolbar row between wrap section-gap" style={{ marginBottom: 18 }}>
      <div className="row wrap">{children}</div>
      <div className="row">
        {updatedAt && (
          <span className="faint" style={{ fontSize: 12 }} title={new Date(updatedAt).toLocaleString()}>
            Updated {ago(updatedAt)}
          </span>
        )}
        {onRefresh && (
          <button
            className="btn sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onRefresh();
              } catch (error) {
                toast("critical", error instanceof Error ? error.message : "Could not refresh. Try again.");
              } finally {
                setBusy(false);
              }
            }}
            title="Reload, skipping cached Stripe data"
          >
            <RefreshCw size={14} className={busy ? "icon-loading" : undefined} />
            {refreshLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function KV({ rows }: { rows: [ReactNode, ReactNode, string?][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v, title], i) => (
        <div key={i} style={{ display: "contents" }}>
          <dt title={title}>{k}</dt>
          <dd className="tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
