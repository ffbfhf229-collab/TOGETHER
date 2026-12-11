"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { AnimatePresence, motion } from "motion/react";
import { Ban, Check, Clock, Flag, Globe2, Languages, MessageCircle, MessageSquareQuote, MoreHorizontal, PartyPopper, Search, Send, ShieldCheck, SlidersHorizontal, Sparkles, Square, Target, Users, X } from "lucide-react";
import { Avatar, Button, ButtonLink, InterestPill, Select, Spinner } from "../ui/core";
import { Confirm, Menu, Modal } from "../ui/overlay";
import { CountrySelect, InterestPicker, LanguagePicker } from "../pickers";
import { ReportDialog, type ReportTarget } from "../report";
import { useToast } from "../ui/toast";
import { useUser } from "../providers";
import { ChatThread, type ConversationDetail } from "../chat/thread";
import { api, errorMessage } from "@/lib/client";
import { useRealtime } from "@/lib/realtime";
import { getCountry, languageName } from "@/lib/geo";
import type { MatchReason, PlanetFilters, PlanetMatch, PlanetState } from "@/lib/types";
import { AVAILABILITY, AVAILABILITY_IDS, GOALS, GOAL_LABEL } from "@/lib/constants";
import { conversationStarters } from "./starters";
import { cn } from "@/lib/cn";
import { Globe } from "./globe";
import { setPlanetActive } from "./pill";

const EXPIRED_TEXT = "Unfortunately, we couldn't find a match right now. Try again later.";

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Friends → Planet: real-time matching with people who are searching right now. */
export function PlanetPanel() {
  const me = useUser();
  const toast = useToast();
  const bounds = me.isMinor ? { min: 13, max: 17 } : { min: 18, max: 99 };
  const defaults: PlanetFilters = { ageMin: bounds.min, ageMax: bounds.max, gender: "any", languages: [], interests: [], countryCode: null, availability: [], goals: [] };
  const { data, error, isLoading, mutate } = useSWR<PlanetState>("/api/planet", {
    refreshInterval: (d) => (d?.status === "searching" ? 4000 : d?.match?.status === "open" ? 15000 : 0),
    revalidateOnFocus: true,
  });
  const [draft, setDraft] = useState<PlanetFilters | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const filters = draft ?? data?.filters ?? defaults;

  useRealtime("planet", (d: { event?: string; by?: string }) => {
    if (d.event === "accepted" && d.by) toast.info(`${d.by} accepted. Your turn!`);
    if (d.event === "declined") toast.info("Your match moved on. You can keep searching.");
    void mutate();
  });

  const status = data?.status ?? "idle";
  const match = data?.match ?? null;
  const showMatch = status === "matched" && match;
  useEffect(() => {
    setPlanetActive(status === "searching" || (status === "matched" && match?.status === "open"));
  }, [status, match?.status]);

  const start = async (f: PlanetFilters = filters) => {
    setBusy(true);
    try {
      const body = {
        ageMin: f.ageMin,
        ageMax: f.ageMax,
        gender: f.gender,
        languages: f.languages,
        interests: f.interests,
        availability: f.availability ?? [],
        goals: f.goals ?? [],
        ...(f.countryCode ? { countryCode: f.countryCode } : {}),
      };
      const s = await api<PlanetState>("/api/planet", { body });
      await mutate(s, { revalidate: false });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    try {
      await mutate(await api<PlanetState>("/api/planet", { method: "DELETE" }), { revalidate: false });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dark relative overflow-hidden rounded-[28px] border border-white/10 bg-[#03050c] text-fg shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_0%,color-mix(in_srgb,var(--accent)_22%,transparent),transparent_70%)]" />
      {isLoading ? (
        <div className="relative flex h-[520px] items-center justify-center"><Spinner className="size-7 text-white/60" /></div>
      ) : error && !data ? (
        <div className="relative flex h-[420px] flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-body text-fg-2">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={() => mutate()}>Try again</Button>
        </div>
      ) : showMatch ? (
        <MatchView match={match} onChanged={(s) => (s ? mutate(s, { revalidate: false }) : mutate())} onSearchAgain={() => start()} />
      ) : (
        <div className="relative grid gap-2 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div className="relative mx-auto aspect-square w-full max-w-[460px]">
            <Globe mode={status === "searching" ? "searching" : "idle"} />
          </div>
          <div className="relative px-5 pb-7 sm:px-8 lg:py-10 lg:pr-10 lg:pl-0">
            <AnimatePresence mode="wait" initial={false}>
              {status === "searching" ? (
                <Searching key="s" state={data!} filters={filters} busy={busy} onStop={stop} />
              ) : (
                <motion.div key="i" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
                  {status === "expired" ? (
                    <>
                      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">No match this time</h2>
                      <p className="mt-2 text-body leading-relaxed text-fg-2">{EXPIRED_TEXT}</p>
                    </>
                  ) : (
                    <>
                      <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-micro font-semibold tracking-wide text-white/80 uppercase"><Globe2 className="size-3.5" /> Planet</p>
                      <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Find a friend, live.</h2>
                      <p className="mt-3 text-body leading-relaxed text-fg-2">
                        We connect you with a real person who is looking right now and fits your filters. Chat first, then decide together.
                      </p>
                    </>
                  )}
                  <FilterSummary filters={filters} onEdit={() => setEditing(true)} />
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Button size="lg" loading={busy} onClick={() => start()} className="min-w-[200px]">
                      <Search className="size-5" /> {status === "expired" ? "Try again" : "Find a Friend"}
                    </Button>
                    <Button size="lg" variant="ghost" onClick={() => setEditing(true)}><SlidersHorizontal className="size-4" /> {status === "expired" ? "Change filters" : "Filters"}</Button>
                  </div>
                  <p className="mt-4 flex items-center gap-2 text-caption text-fg-3">
                    <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-success" /></span>
                    {data && data.searchingNow > 0 ? `${data.searchingNow} ${data.searchingNow === 1 ? "person is" : "people are"} searching right now` : "Nobody else is searching this second. Start a search and others can find you for 10 minutes."}
                  </p>
                  <SafetyNote minor={me.isMinor} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
      <Modal open={editing} onClose={() => setEditing(false)} title="Planet filters" size="lg">
        {editing && (
          <FilterForm
            value={filters}
            bounds={bounds}
            onApply={(f) => {
              setDraft(f);
              setEditing(false);
              if (status === "searching") void start(f);
            }}
          />
        )}
      </Modal>
    </section>
  );
}

function SafetyNote({ minor }: { minor: boolean }) {
  return (
    <p className="mt-5 flex gap-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-[12.5px] leading-relaxed text-fg-3">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
      <span>
        {minor ? "You'll only meet other members under 18." : "You'll only meet other adults."} Nobody sees where you are. Never share your address, school or passwords, and report anything that feels wrong.
      </span>
    </p>
  );
}

function FilterSummary({ filters, onEdit }: { filters: PlanetFilters; onEdit: () => void }) {
  const country = getCountry(filters.countryCode);
  const chips = [
    filters.ageMax >= 99 ? `${filters.ageMin}+ years` : `${filters.ageMin}–${filters.ageMax} years`,
    { any: "Anyone", female: "Women", male: "Men", diverse: "Diverse" }[filters.gender],
    country ? `${country.flag} ${country.name}` : "Anywhere",
    filters.languages.length ? filters.languages.map(languageName).join(", ") : "Any language",
    filters.interests.length ? `${filters.interests.length} interest${filters.interests.length === 1 ? "" : "s"}` : "Any interests",
    filters.availability?.length ? filters.availability.map((a) => AVAILABILITY[a]).join(", ") : "Any time",
    ...(filters.goals?.length ? [filters.goals.map((g) => GOAL_LABEL[g]).join(", ")] : []),
  ];
  return (
    <button type="button" onClick={onEdit} className="mt-5 flex flex-wrap gap-1.5 text-left" aria-label="Edit filters">
      {chips.map((c) => (
        <span key={c} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-caption font-semibold text-white/80 transition hover:bg-white/10">{c}</span>
      ))}
    </button>
  );
}

function Searching({ state, filters, busy, onStop }: { state: PlanetState; filters: PlanetFilters; busy: boolean; onStop: () => void }) {
  const now = useNow(true);
  const total = state.expiresAt && state.startedAt ? new Date(state.expiresAt).getTime() - new Date(state.startedAt).getTime() : 600_000;
  const left = state.expiresAt ? new Date(state.expiresAt).getTime() - now : 0;
  const pct = Math.min(100, Math.max(0, 100 - (left / total) * 100));
  const tips = [
    filters.interests.length ? "Looking for people who share your interests…" : "Looking for people with something in common…",
    "Checking who's online right now…",
    "Only people in your age group can match with you.",
    "Keep this screen open while we search.",
  ];
  const tip = tips[Math.floor(now / 4000) % tips.length];
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} aria-live="polite">
      <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-accent/20 px-3 py-1 text-micro font-semibold tracking-wide text-white uppercase">
        <span className="size-1.5 animate-pulse rounded-full bg-white" /> Searching
      </p>
      <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Scanning the planet…</h2>
      <p className="mt-3 min-h-[3em] text-body leading-relaxed text-fg-2">{tip}</p>
      <div className="mt-5">
        <div className="mb-1.5 flex justify-between text-caption font-semibold text-fg-3">
          <span>{state.searchingNow > 0 ? `${state.searchingNow} searching now` : "Waiting for others"}</span>
          <span className="tabular-nums">{mmss(left)} left</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-accent-gradient transition-[width] duration-1000 ease-linear" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <Button size="lg" variant="secondary" className="mt-6" loading={busy} onClick={onStop}><Square className="size-4" /> Stop searching</Button>
    </motion.div>
  );
}

function FilterForm({ value, bounds, onApply }: { value: PlanetFilters; bounds: { min: number; max: number }; onApply: (f: PlanetFilters) => void }) {
  const [f, setF] = useState<PlanetFilters>({ ...value, availability: value.availability ?? [], goals: value.goals ?? [] });
  const set = <K extends keyof PlanetFilters>(k: K, v: PlanetFilters[K]) => setF((x) => ({ ...x, [k]: v }));
  const ages = Array.from({ length: bounds.max - bounds.min + 1 }, (_, k) => bounds.min + k);
  return (
    <div className="space-y-6">
      <div>
        <p className="mb-2 text-callout font-semibold">Age range</p>
        <div className="grid grid-cols-2 gap-3">
          <Select value={String(f.ageMin)} onChange={(e) => set("ageMin", Math.min(Number(e.target.value), f.ageMax))} aria-label="Minimum age">
            {ages.map((a) => <option key={a} value={a}>From {a}</option>)}
          </Select>
          <Select value={String(f.ageMax)} onChange={(e) => set("ageMax", Math.max(Number(e.target.value), f.ageMin))} aria-label="Maximum age">
            {ages.map((a) => <option key={a} value={a}>To {a}{a === 99 ? "+" : ""}</option>)}
          </Select>
        </div>
      </div>
      <Select label="Gender preference" value={f.gender} onChange={(e) => set("gender", e.target.value as PlanetFilters["gender"])}>
        <option value="any">Anyone</option>
        <option value="female">Women</option>
        <option value="male">Men</option>
        <option value="diverse">Diverse</option>
      </Select>
      <CountrySelect label="Country or region" value={f.countryCode ?? ""} onChange={(v) => set("countryCode", v || null)} allowEmpty="Anywhere" />
      <div>
        <p className="mb-2 flex items-center gap-2 text-callout font-semibold"><Languages className="size-4" /> Speaks</p>
        <LanguagePicker value={f.languages} onChange={(v) => set("languages", v)} max={5} />
      </div>
      <div>
        <p className="mb-1 text-callout font-semibold">Hobbies &amp; interests</p>
        <p className="mb-3 text-caption text-fg-3">Pick up to 10. Your match will share at least one of them.</p>
        <InterestPicker value={f.interests} onChange={(v) => set("interests", v)} max={10} />
      </div>
      <div>
        <p className="mb-1 flex items-center gap-2 text-callout font-semibold"><Clock className="size-4" /> Usually free</p>
        <p className="mb-3 text-caption text-fg-3">Only meet people who said they have time then. Leave empty for anyone.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Usually free">
          {AVAILABILITY_IDS.map((a) => {
            const on = (f.availability ?? []).includes(a);
            return (
              <button key={a} type="button" aria-pressed={on} onClick={() => set("availability", on ? f.availability.filter((x) => x !== a) : [...(f.availability ?? []), a])} className={cn("h-10 rounded-full border px-4 text-callout font-medium transition", on ? "border-accent bg-accent-soft text-accent" : "border-line hover:bg-surface-2")}>
                {AVAILABILITY[a]}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="mb-1 flex items-center gap-2 text-callout font-semibold"><Target className="size-4" /> Looking to</p>
        <p className="mb-3 text-caption text-fg-3">Meet people who want the same from TOGETHER. Leave empty for anyone.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Friendship goals">
          {GOALS.map((g) => {
            const on = f.goals.includes(g.id);
            return (
              <button key={g.id} type="button" aria-pressed={on} onClick={() => set("goals", on ? f.goals.filter((x) => x !== g.id) : [...f.goals, g.id])} className={cn("h-10 rounded-full border px-4 text-callout font-medium transition", on ? "border-accent bg-accent-soft text-accent" : "border-line hover:bg-surface-2")}>
                {g.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="sticky bottom-0 -mx-6 -mb-6 flex gap-3 border-t border-line bg-surface px-6 py-4">
        <Button variant="secondary" size="lg" onClick={() => setF({ ageMin: bounds.min, ageMax: bounds.max, gender: "any", languages: [], interests: [], countryCode: null, availability: [], goals: [] })}>Reset</Button>
        <Button size="lg" block onClick={() => onApply(f)}><Check className="size-4" /> Save filters</Button>
      </div>
    </div>
  );
}

/** Ice-breakers built from what the two of you really have in common; one tap sends it to the intro chat. */
function Starters({ match, conversationId }: { match: PlanetMatch; conversationId: string }) {
  const toast = useToast();
  const [sent, setSent] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const ideas = conversationStarters(match).filter((s) => !sent.includes(s));
  if (!ideas.length) return null;
  const send = async (text: string) => {
    setBusy(text);
    try {
      await api(`/api/conversations/${conversationId}/messages`, { body: { body: text } });
      setSent((s) => [...s, text]);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-5">
      <p className="mb-2 flex items-center gap-1.5 text-micro font-semibold tracking-wide text-fg-3 uppercase"><MessageSquareQuote className="size-3.5" /> Break the ice</p>
      <ul className="space-y-1.5">
        {ideas.map((s) => (
          <li key={s}>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => send(s)}
              className="group flex w-full items-start gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2.5 text-left text-[13.5px] leading-snug text-fg-2 transition hover:border-white/20 hover:bg-white/10 hover:text-white disabled:opacity-60"
            >
              <span className="flex-1">{s}</span>
              {busy === s ? <Spinner className="size-4" /> : <Send className="mt-0.5 size-4 shrink-0 text-accent opacity-70 transition group-hover:opacity-100" aria-label="Send" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const REASON_TEXT: Record<MatchReason, string> = {
  interests: "shared interests",
  language: "a common language",
  availability: "free at similar times",
  country: "the same country",
  age: "a similar age",
};

/** How well two people fit, from real overlaps in their profiles (computed on the server). */
function Compatibility({ value, reasons }: { value: number; reasons: MatchReason[] }) {
  const list = reasons.map((r) => REASON_TEXT[r]);
  const text = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
  return (
    <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-3.5">
      <div className="flex items-center justify-between text-caption font-semibold">
        <span className="text-fg-2">Compatibility</span>
        <span className="text-white tabular-nums">{value}%</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10" role="meter" aria-label="Compatibility" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <motion.div className="h-full rounded-full bg-accent-gradient" initial={{ width: 0 }} animate={{ width: `${value}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      {text && <p className="mt-2 text-[12.5px] leading-relaxed text-fg-3">Based on {text}.</p>}
    </div>
  );
}

function MatchView({ match, onChanged, onSearchAgain }: { match: PlanetMatch; onChanged: (s?: PlanetState) => void; onSearchAgain: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<"accept" | "decline" | "block" | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [blockAsk, setBlockAsk] = useState(false);
  const [friendsChat, setFriendsChat] = useState<string | null>(null);
  const o = match.other;
  const name = o.displayName || o.nickname;
  const country = getCountry(o.countryCode);
  const { data: conv } = useSWR<{ conversation: ConversationDetail }>(match.conversationId && match.status === "open" ? `/api/conversations/${match.conversationId}` : null);

  const decide = async (decision: "accept" | "decline") => {
    setBusy(decision);
    try {
      const r = await api<{ match: PlanetMatch; conversationId: string | null }>(`/api/planet/matches/${match.id}`, { method: "PATCH", body: { decision } });
      if (r.match.status === "friends") setFriendsChat(r.conversationId);
      if (decision === "decline") {
        toast.info("Searching for someone else…");
        onSearchAgain();
      } else onChanged();
    } catch (e) {
      toast.error(e);
      onChanged();
    } finally {
      setBusy(null);
    }
  };
  const block = async () => {
    setBusy("block");
    try {
      await api(`/api/members/${o.id}/block`, { method: "POST" });
      toast.success(`${o.nickname} is blocked.`);
      onSearchAgain();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
      setBlockAsk(false);
    }
  };

  if (match.status === "friends") {
    return (
      <div className="relative flex min-h-[460px] flex-col items-center justify-center px-6 py-12 text-center">
        <div className="absolute inset-0 opacity-60"><Globe mode="matched" /></div>
        <div className="relative">
          <span className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl bg-accent-gradient text-white"><PartyPopper className="size-8" /></span>
          <h2 className="text-3xl font-semibold tracking-tight">You and {name} are friends!</h2>
          <p className="mx-auto mt-2 max-w-md text-body text-fg-2">Your chat stays in Messages. Plan something together.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <ButtonLink href={`/chats/${friendsChat ?? match.conversationId}`} size="lg"><MessageCircle className="size-5" /> Open chat</ButtonLink>
            <Button size="lg" variant="secondary" onClick={onSearchAgain}><Search className="size-4" /> Find another friend</Button>
          </div>
        </div>
      </div>
    );
  }

  if (match.status !== "open") {
    return (
      <div className="relative flex min-h-[420px] flex-col items-center justify-center px-6 py-12 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">{match.status === "expired" ? "This match expired" : `${name} moved on`}</h2>
        <p className="mx-auto mt-2 max-w-md text-body text-fg-2">No worries — there are more people to meet.</p>
        <Button size="lg" className="mt-6" onClick={onSearchAgain}><Search className="size-4" /> Keep searching</Button>
      </div>
    );
  }

  return (
    <div className="relative grid lg:grid-cols-[360px_1fr]">
      <div className="border-b border-white/10 p-5 sm:p-7 lg:border-r lg:border-b-0">
        <p className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-accent/25 px-3 py-1 text-micro font-semibold tracking-wide text-white uppercase"><Sparkles className="size-3.5" /> It&apos;s a match</p>
        <div className="flex items-center gap-4">
          <Avatar src={o.avatarUrl} name={o.nickname} size={72} />
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-semibold tracking-tight">{name}</h2>
            <p className="truncate text-callout text-fg-3">
              @{o.nickname}{o.age !== null && ` · ${o.age}`}{country && ` · ${country.flag} ${country.name}`}
            </p>
          </div>
          <Menu
            className="ml-auto"
            trigger={(p) => <button {...p} type="button" aria-label="More" className="flex size-9 items-center justify-center rounded-full text-fg-3 hover:bg-white/10"><MoreHorizontal className="size-5" /></button>}
            items={[
              { label: "View profile", icon: <Users />, onSelect: () => window.open(`/u/${o.nickname}`, "_blank", "noopener") },
              { label: "Report", icon: <Flag />, onSelect: () => setReport({ type: "user", id: o.id, label: o.nickname }), danger: true },
              { label: "Block", icon: <Ban />, onSelect: () => setBlockAsk(true), danger: true },
            ]}
          />
        </div>
        {match.compatibility !== null && <Compatibility value={match.compatibility} reasons={match.matchReasons} />}
        {o.bio && <p className="mt-4 line-clamp-4 text-[14.5px] leading-relaxed text-fg-2">{o.bio}</p>}
        {match.sharedInterests.length > 0 && (
          <div className="mt-5">
            <p className="mb-2 text-micro font-semibold tracking-wide text-fg-3 uppercase">You both like</p>
            <div className="flex flex-wrap gap-1.5">{match.sharedInterests.map((i) => <InterestPill key={i.id} interest={i} />)}</div>
          </div>
        )}
        {o.languages.length > 0 && (
          <p className="mt-4 flex items-center gap-2 text-caption text-fg-3"><Languages className="size-4" /> {o.languages.map(languageName).join(", ")}</p>
        )}
        {o.availability?.length > 0 && (
          <p className="mt-2 flex items-center gap-2 text-caption text-fg-3"><Clock className="size-4" /> Usually free: {o.availability.map((a) => AVAILABILITY[a]).join(", ")}</p>
        )}
        {o.goals?.length > 0 && (
          <p className="mt-2 flex items-center gap-2 text-caption text-fg-3"><Target className="size-4" /> Here to: {o.goals.map((g) => GOAL_LABEL[g].toLowerCase()).join(", ")}</p>
        )}
        {match.conversationId && <Starters match={match} conversationId={match.conversationId} />}
        <div className="mt-6 grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" loading={busy === "decline"} disabled={!!busy} onClick={() => decide("decline")}><X className="size-5" /> Decline</Button>
          <Button size="lg" loading={busy === "accept"} disabled={!!busy || match.myDecision === "accepted"} onClick={() => decide("accept")}>
            <Check className="size-5" /> {match.myDecision === "accepted" ? "Accepted" : "Accept Friend"}
          </Button>
        </div>
        <p className="mt-3 text-center text-caption text-fg-3" aria-live="polite">
          {match.myDecision === "accepted"
            ? `Waiting for ${name}…`
            : match.theirDecision === "accepted"
              ? `${name} accepted — your turn!`
              : "You become friends when you both accept."}
        </p>
      </div>
      <div className="flex h-[460px] min-h-0 flex-col lg:h-[560px]">
        <div className="flex items-center gap-2 border-b border-white/10 px-5 py-3 text-callout font-semibold text-fg-2">
          <MessageCircle className="size-4" /> Intro chat
          <span className="ml-auto text-micro font-normal text-fg-3">Closes if either of you declines</span>
        </div>
        {conv ? <ChatThread conv={conv.conversation} /> : <div className="flex flex-1 items-center justify-center"><Spinner /></div>}
      </div>
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={blockAsk}
        onClose={() => setBlockAsk(false)}
        title={`Block ${o.nickname}?`}
        text="They can't find, match with or message you any more, and this intro chat ends."
        confirmLabel="Block"
        danger
        loading={busy === "block"}
        onConfirm={block}
      />
    </div>
  );
}
