"use client";
import { useState } from "react";
import { Megaphone, Package, Rocket } from "lucide-react";
import { ReleaseList } from "./release-list";
import { Announcements } from "./announcements";
import { Deploys } from "./deploys";

const TABS = [
  ["releases", "Releases", Package],
  ["announcements", "Announcements", Megaphone],
  ["deploys", "Deploys", Rocket],
] as const;
type Tab = (typeof TABS)[number][0];

export function ReleasesView() {
  const [tab, setTab] = useState<Tab>("releases");
  return (
    <div data-testid="releases">
      <div className="tabs" role="tablist" aria-label="Updates and releases">
        {TABS.map(([k, label, Icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`tab-${k}`}>
            <Icon size={14} style={{ verticalAlign: -2, marginRight: 6 }} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tab === "releases" ? <ReleaseList /> : tab === "announcements" ? <Announcements /> : <Deploys />}</div>
    </div>
  );
}
