"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/client";
import { FEED_SHOW, FEED_SHOW_KEYS, MAX_FEED_GAMES, type FeedPrefs, type FeedShowKey } from "@/lib/feed-prefs";
import type { Interest } from "@/lib/types";
import { LanguagePicker } from "./pickers";
import { FeedPreferencesCard } from "./feed-preferences";
import { Button, Card, Input, InterestPill, SectionTitle, Skeleton, Switch } from "./ui/core";
import { useToast } from "./ui/toast";

/** Settings → Feed: what For you shows, in which languages, and the games it looks out for. */
export function FeedSettings() {
  const toast = useToast();
  const { data, mutate } = useSWR<{ feed: FeedPrefs }>("/api/settings/feed");
  const { data: me } = useSWR<{ profile: { interests: Interest[] } }>("/api/profile/me");
  const [game, setGame] = useState("");
  const feed = data?.feed;

  const save = async (patch: Partial<Omit<FeedPrefs, "show">> & { show?: Partial<FeedPrefs["show"]> }) => {
    if (!feed) return;
    const optimistic = { feed: { ...feed, ...patch, show: { ...feed.show, ...patch.show } } };
    try {
      await mutate(api<{ feed: FeedPrefs }>("/api/settings/feed", { method: "PATCH", body: patch }), { optimisticData: optimistic, rollbackOnError: true, revalidate: false });
    } catch (e) {
      toast.error(e);
    }
  };
  const addGame = (e: FormEvent) => {
    e.preventDefault();
    const name = game.trim().slice(0, 40);
    if (!feed || !name) return;
    if (feed.games.some((g) => g.toLowerCase() === name.toLowerCase())) return setGame("");
    setGame("");
    void save({ games: [...feed.games, name] });
  };

  if (!feed) return <Card><Skeleton className="h-6 w-1/3 rounded" /><Skeleton className="mt-4 h-40 rounded-xl" /></Card>;
  return (
    <>
      <Card>
        <SectionTitle>In For you</SectionTitle>
        <p className="-mt-1 mb-3 text-callout text-fg-2">Switch off what you don&apos;t want to see. The tabs for videos and questions keep showing them when you open them.</p>
        <div className="divide-y divide-line">
          {FEED_SHOW_KEYS.map((k: FeedShowKey) => (
            <div key={k} className="py-2">
              <Switch checked={feed.show[k]} onChange={(on) => save({ show: { [k]: on } })} label={FEED_SHOW[k].label} description={FEED_SHOW[k].hint} />
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle>Languages</SectionTitle>
        <p className="-mt-1 mb-3 text-callout text-fg-2">Posts by people who speak these come first. Leave it empty to see every language the same way.</p>
        <LanguagePicker value={feed.languages} onChange={(languages) => save({ languages })} />
      </Card>

      <Card>
        <SectionTitle>Favourite games</SectionTitle>
        <p className="-mt-1 mb-3 text-callout text-fg-2">Posts that mention them come first. Up to {MAX_FEED_GAMES}.</p>
        {feed.games.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-1.5">
            {feed.games.map((g) => (
              <li key={g} className="inline-flex h-9 items-center gap-1 rounded-full bg-surface-2 pl-3.5 pr-1 text-callout font-medium">
                {g}
                <button type="button" aria-label={`Remove ${g}`} onClick={() => save({ games: feed.games.filter((x) => x !== g) })} className="grid size-7 place-items-center rounded-full text-fg-3 hover:bg-surface-3 hover:text-fg">
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {feed.games.length < MAX_FEED_GAMES && (
          <form onSubmit={addGame} className="flex gap-2">
            <Input aria-label="Add a game" placeholder="e.g. Valorant, Minecraft, Chess" value={game} maxLength={40} onChange={(e) => setGame(e.target.value)} className="flex-1" />
            <Button type="submit" variant="secondary" disabled={!game.trim()}><Plus /> Add</Button>
          </form>
        )}
      </Card>

      <Card>
        <SectionTitle action={<Link href="/profile/edit" className="tap text-callout font-semibold text-accent">Edit</Link>}>Interests</SectionTitle>
        <p className="-mt-1 mb-3 text-callout text-fg-2">The interests on your profile shape For you the most.</p>
        {me ? (
          me.profile.interests.length ? <div className="flex flex-wrap gap-1.5">{me.profile.interests.map((i) => <InterestPill key={i.id} interest={i} size="sm" />)}</div> : <p className="text-callout text-fg-3">No interests yet.</p>
        ) : <Skeleton className="h-8 w-2/3 rounded-full" />}
      </Card>

      <FeedPreferencesCard />
    </>
  );
}
