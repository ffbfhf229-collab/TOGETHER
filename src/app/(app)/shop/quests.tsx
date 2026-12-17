"use client";

import { useState } from "react";
import useSWR from "swr";
import { ArrowRight, Check } from "lucide-react";
import { Button, ButtonLink, Empty, ErrorState, Skeleton } from "@/components/ui/core";
import { Coins } from "@/components/coin";
import { useBadges, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { dateOnly } from "@/lib/format";
import { QUEST_CATEGORIES, QUEST_METRICS, type Quest, type QuestCategory } from "@/lib/shop";
import { timeLeft } from "./item-tile";

/** Small things to do, counted by the server from what really happened. */
export function QuestsTab() {
  const { data, error, mutate } = useSWR<{ items: Quest[] }>("/api/shop/quests");
  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) return <div role="status" aria-label="Loading quests" className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-card" />)}</div>;
  if (!data.items.length) return <Empty title="No quests right now" text="New ones will show up here." />;
  const ready = data.items.filter((q) => q.status === "ready");
  return (
    <div className="max-w-4xl">
      {ready.length > 0 && (
        <p className="mb-8 text-title-3 font-semibold">
          {ready.length === 1 ? "One reward is" : `${ready.length} rewards are`} waiting for you: <Coins amount={ready.reduce((a, q) => a + q.reward, 0)} className="align-bottom" />
        </p>
      )}
      {(Object.keys(QUEST_CATEGORIES) as QuestCategory[]).map((c) => {
        const quests = data.items.filter((q) => q.category === c);
        if (!quests.length) return null;
        const resets = (c === "daily" || c === "weekly") && timeLeft(quests[0].resetsAt);
        return (
          <section key={c} className="mt-12 first:mt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 className="text-title-2">{QUEST_CATEGORIES[c].label}</h2>
              <p className="text-callout text-fg-3">{resets || QUEST_CATEGORIES[c].hint}</p>
            </div>
            <ul className="frame mt-4 divide-y divide-line px-5 sm:px-6">
              {quests.map((q) => <QuestRow key={q.id} quest={q} onChange={() => mutate()} />)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function QuestRow({ quest: q, onChange }: { quest: Quest; onChange: () => Promise<unknown> }) {
  const me = useUser();
  const toast = useToast();
  const { refresh } = useBadges();
  const [busy, setBusy] = useState(false);
  const metric = QUEST_METRICS[q.metric];
  const shown = Math.min(q.progress, q.target);
  const claimed = q.status === "claimed";
  const claim = async () => {
    setBusy(true);
    try {
      const { coins } = await api<{ coins: number; balance: number }>(`/api/shop/quests/${q.id}/claim`, { method: "POST" });
      toast.success(`${coins.toLocaleString("en")} Coins added`);
      void refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      await onChange();
      setBusy(false);
    }
  };
  return (
    <li className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-3 py-5 sm:grid-cols-[minmax(0,1fr)_5.5rem_9.5rem]", claimed && "opacity-60")}>
      <div className="min-w-0">
        <h3 className="text-body font-semibold">{q.title}</h3>
        <p className="text-callout text-fg-2">{q.description}</p>
        <div className="mt-2.5 flex items-center gap-3">
          <div role="progressbar" aria-label={metric.label} aria-valuemin={0} aria-valuemax={q.target} aria-valuenow={shown} className="h-2 w-full max-w-64 overflow-hidden rounded-full bg-surface-3 shadow-[inset_0_1px_2px_rgb(0_0_0/0.25)]">
            <div className={cn("progress-fill h-full origin-left rounded-full transition-transform duration-700 ease-[var(--ease-out-expo)]", claimed || q.status === "ready" ? "bg-success shadow-[0_0_12px_var(--success)]" : "bg-accent-grad shadow-[0_0_10px_-2px_var(--accent-fill)]")} style={{ transform: `scaleX(${q.target ? shown / q.target : 0})` }} />
          </div>
          <span className="tabular shrink-0 text-caption text-fg-3">{shown.toLocaleString("en")} of {q.target.toLocaleString("en")}{q.scope === "shared" && " together"}</span>
        </div>
        {q.scope === "shared" && q.status === "open" && !q.contributed && <p className="mt-1.5 text-caption text-fg-3">Take part at least once to share the reward.</p>}
        {q.category !== "daily" && q.category !== "weekly" && q.endsAt && <p className="mt-1.5 text-caption text-fg-3">Ends on {dateOnly(q.endsAt)}</p>}
      </div>
      <Coins amount={q.reward} sign className="justify-self-end text-body max-sm:row-start-1 max-sm:col-start-2" />
      <div className="max-sm:col-span-2 sm:justify-self-end">
        {claimed ? (
          <span className="celebrate inline-flex h-10 items-center gap-1.5 text-callout font-semibold text-success"><Check className="size-4" /> Claimed</span>
        ) : q.status === "ready" ? (
          <Button variant="accent" loading={busy} disabled={me.needsGuardian} onClick={claim} className="sheen">Claim reward</Button>
        ) : (
          <ButtonLink href={metric.href} variant="secondary" size="sm">{metric.cta} <ArrowRight /></ButtonLink>
        )}
      </div>
    </li>
  );
}
