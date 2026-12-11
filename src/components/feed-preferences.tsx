"use client";

import { useState } from "react";
import useSWR from "swr";
import { Rss } from "lucide-react";
import { api } from "@/lib/client";
import type { Interest } from "@/lib/types";
import { Avatar, Button, Card, InterestIcon, SectionTitle, Skeleton } from "./ui/core";
import { useToast } from "./ui/toast";

type Prefs = { hiddenTopics: Interest[]; lessFrom: { id: string; nickname: string; avatarUrl: string | null }[] };

/** Topics and creators the member asked "For you" to leave out, each with an undo. */
export function FeedPreferencesCard() {
  const toast = useToast();
  const { data, mutate } = useSWR<Prefs>("/api/feed/preferences");
  const [busy, setBusy] = useState<string | null>(null);

  const undo = async (key: string, body: { kind: "hide_category"; categoryId: string } | { kind: "less_from_author"; authorId: string }) => {
    setBusy(key);
    try {
      await api("/api/feed/preferences", { method: "DELETE", body });
      await mutate();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="p-5">
      <SectionTitle><span className="flex items-center gap-2"><Rss className="size-5 text-accent" /> Your feed</span></SectionTitle>
      {!data ? (
        <Skeleton className="h-16" />
      ) : !data.hiddenTopics.length && !data.lessFrom.length ? (
        <p className="text-callout text-fg-2">
          You haven&apos;t hidden any topics or creators. Use the <strong className="font-semibold text-fg">···</strong> menu on a post to see more or less of something in For you.
        </p>
      ) : (
        <div className="space-y-4">
          {data.hiddenTopics.length > 0 && (
            <div>
              <p className="mb-2 text-caption font-semibold text-fg-3">Hidden topics</p>
              <ul className="divide-y divide-line">
                {data.hiddenTopics.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-surface-2" style={{ color: t.color }}><InterestIcon name={t.icon} /></span>
                    <span className="flex-1 text-body font-medium">{t.name}</span>
                    <Button size="sm" variant="secondary" loading={busy === `t:${t.id}`} onClick={() => undo(`t:${t.id}`, { kind: "hide_category", categoryId: t.id })}>Show again</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.lessFrom.length > 0 && (
            <div>
              <p className="mb-2 text-caption font-semibold text-fg-3">Shown less often</p>
              <ul className="divide-y divide-line">
                {data.lessFrom.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <Avatar src={c.avatarUrl} name={c.nickname} size={36} />
                    <span className="flex-1 truncate text-body font-medium">{c.nickname}</span>
                    <Button size="sm" variant="secondary" loading={busy === `a:${c.id}`} onClick={() => undo(`a:${c.id}`, { kind: "less_from_author", authorId: c.id })}>Show again</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
