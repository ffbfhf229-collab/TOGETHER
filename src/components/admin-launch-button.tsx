"use client";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { api } from "@/lib/client";
import { Button } from "./ui/core";

export function AdminLaunchButton({ configured }: { configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [destination, setDestination] = useState("");
  const launch = async () => {
    // Reserve a tab during the click; popup blockers reject windows opened after await.
    const tab = window.open("about:blank", "_blank");
    if (tab) {
      tab.opener = null;
      tab.document.head.innerHTML = '<meta name="referrer" content="no-referrer"><title>Opening TOGETHER Admin</title>';
      tab.document.body.textContent = "Verifying access to TOGETHER Admin…";
    }
    setBusy(true);
    setError("");
    try {
      const { url } = await api<{ url: string }>("/api/admin/console", { method: "POST" });
      if (tab && !tab.closed) tab.location.replace(url);
      else { setDestination(url); setError("Your browser blocked the new tab. Use the verified link below."); }
    } catch (e) {
      tab?.close();
      setError(e instanceof Error ? e.message : "Could not open the dashboard. Try again.");
    } finally { setBusy(false); }
  };
  return <div><Button size="lg" loading={busy} disabled={!configured} onClick={launch}>Open Admin Dashboard <ArrowUpRight /></Button>{error && <p className="mt-3 text-callout text-danger" role="alert">{error}</p>}{destination && <a className="mt-3 inline-block text-callout underline" href={destination} target="_blank" rel="noopener noreferrer">Open verified Admin Dashboard</a>}</div>;
}
