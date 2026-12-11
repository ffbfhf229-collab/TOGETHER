"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import useSWR from "swr";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft, ArrowRight, BadgeCheck, Bookmark, BookmarkCheck, Building2, CalendarDays, Check, Compass, Hash, HeartHandshake, LocateFixed, MapPin, ShieldCheck, Sparkles, Trophy,
  UserPlus, UserRoundSearch, Users,
} from "lucide-react";
import { Logo } from "@/components/brand";
import { Avatar, Button, Input, Notice, Select, Skeleton, Switch, Textarea } from "@/components/ui/core";
import { AvatarUpload, CountrySelect, InterestPicker, LanguagePicker } from "@/components/pickers";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { GOALS, bioLimit, interestLimit, type Goal } from "@/lib/constants";
import { dateTime } from "@/lib/format";
import type { ClubSummary, CommunitySummary, EventItem, SuggestedPerson } from "@/lib/types";

type Errors = Record<string, string>;
type Suggestions = { people: SuggestedPerson[]; communities: CommunitySummary[]; clubs: ClubSummary[]; events: EventItem[]; city: string | null };

const GOAL_ICONS: Record<Goal, ReactNode> = {
  find_friends: <UserRoundSearch />,
  find_team: <Trophy />,
  find_club: <Compass />,
  join_communities: <Users />,
  create_community: <Hash />,
  create_club: <Building2 />,
};

/** Where the first goal a member picks takes them once they finish. */
const FIRST_STOP: Record<Goal, { href: string; label: string }> = {
  find_friends: { href: "/friends", label: "Find Friends" },
  find_team: { href: "/activities", label: "Activities" },
  find_club: { href: "/clubs", label: "Clubs" },
  join_communities: { href: "/communities", label: "Communities" },
  create_community: { href: "/communities/new", label: "Create a community" },
  create_club: { href: "/clubs/apply", label: "the club application" },
};

const GROUPS: { title: string; ids: Goal[] }[] = [
  { title: "Meet and join", ids: ["find_friends", "find_team", "find_club", "join_communities"] },
  { title: "Build something", ids: ["create_community", "create_club"] },
];

/**
 * Welcome → interests → goal → location → picked for you → profile.
 *
 * The answers are saved when the member leaves the location step, so the
 * "Picked for you" step can show real matches (same rules as Discover) and
 * join, add or save them right away. The last step only adds the optional
 * profile details.
 */
const STEP_LABELS = ["Welcome", "Interests", "Goal", "Location", "For you", "Profile"];
const S = { welcome: 0, interests: 1, goals: 2, location: 3, picks: 4, profile: 5 } as const;

export function OnboardingFlow({ defaults }: { defaults: { countryCode: string; languages: string[] } }) {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<number>(S.welcome);
  // Each step starts at the top, with the progress bar in view.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [avatar, setAvatar] = useState<{ id: string; url: string } | null>(null);
  const [f, setF] = useState({
    bio: "",
    gender: "unspecified",
    countryCode: defaults.countryCode,
    city: "",
    languages: defaults.languages,
    interests: [] as string[],
    goals: [] as Goal[],
    shareLocation: false,
  });
  /** What was last saved (so going back and forth only saves real changes). */
  const [saved, setSaved] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const maxBio = bioLimit(me.plan);
  const maxInterests = interestLimit(me.plan);
  const firstStop = f.goals[0] ? FIRST_STOP[f.goals[0]] : null;
  const core = { countryCode: f.countryCode, city: f.city.trim(), languages: f.languages, interests: f.interests, goals: f.goals };

  const validate = (s: number): Errors => {
    const e: Errors = {};
    if (s === S.interests && f.interests.length < 3) e.interests = "Pick at least 3 interests";
    if (s === S.goals && !f.goals.length) e.goals = "Pick at least one";
    if (s === S.location) {
      if (!f.countryCode) e.countryCode = "Choose your country";
      if (!f.city.trim()) e.city = "Enter your city";
      else if (!/^[\p{L}\p{M}\s.'’-]+$/u.test(f.city.trim())) e.city = "Use letters only";
      if (!f.languages.length) e.languages = "Pick at least one language";
    }
    if (s === S.profile && f.bio.length > maxBio) e.bio = `Up to ${maxBio} characters`;
    return e;
  };

  const stepOfField = (k: string) =>
    k === "goals" ? S.goals : k === "interests" ? S.interests : ["city", "countryCode", "languages"].includes(k) ? S.location : S.profile;

  /** Saves interests, goal and location (marks onboarding as done), then asks for location if wanted. */
  const saveCore = async () => {
    const snapshot = JSON.stringify(core);
    if (saved === snapshot) return true;
    try {
      await api("/api/onboarding", { body: { ...core, gender: "unspecified", bio: "", avatarId: null } });
      setSaved(snapshot);
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setErrors(err.fields);
        setStep(stepOfField(Object.keys(err.fields)[0] ?? ""));
      }
      toast.error(err);
      return false;
    }
    if (f.shareLocation && "geolocation" in navigator) {
      await new Promise<void>((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (pos) => api("/api/profile/location", { method: "PUT", body: { lat: pos.coords.latitude, lng: pos.coords.longitude } }).catch(() => null).finally(resolve),
          () => {
            toast.info("Location wasn't shared. You can turn it on later in Find Friends.");
            resolve();
          },
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 3_600_000 },
        ),
      );
    }
    return true;
  };

  const next = async () => {
    const e = validate(step);
    setErrors(e);
    if (Object.keys(e).length) return;
    if (step === S.location) {
      setBusy(true);
      const ok = await saveCore();
      setBusy(false);
      if (!ok) return;
    }
    setStep((s) => s + 1);
  };

  const finish = async () => {
    const e = validate(S.profile);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (!(await saveCore())) return setBusy(false);
      const extras = { ...(f.bio.trim() ? { bio: f.bio.trim() } : {}), ...(f.gender !== "unspecified" ? { gender: f.gender } : {}), ...(avatar ? { avatarId: avatar.id } : {}) };
      if (Object.keys(extras).length) await api("/api/profile/me", { method: "PATCH", body: extras });
      router.replace(firstStop?.href ?? "/home");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setErrors(err.fields);
        setStep(stepOfField(Object.keys(err.fields)[0] ?? ""));
      }
      toast.error(err);
      setBusy(false);
    }
  };

  const toggleGoal = (id: Goal) => set("goals", f.goals.includes(id) ? f.goals.filter((x) => x !== id) : [...f.goals, id]);

  const name = me.displayName || me.nickname;
  const steps = [
    { title: `Welcome to TOGETHER, ${name}`, sub: "A place to find your people: friends, teams, clubs and communities around what you love, near you." },
    { title: "What are you into?", sub: "Pick at least 3. Your feed and suggestions are built from these." },
    { title: "What brings you here?", sub: "Pick one or more. Your first pick is where we'll start you." },
    { title: "Where are you?", sub: "We use this to show people, clubs and events near you. Never your exact location." },
    { title: "Picked for you", sub: "Matches for your interests and city. Join or save what you like, or skip it all." },
    { title: "Last step: your profile", sub: "A photo and a few words help people recognise you. Both are optional." },
  ];
  const hint = [
    "Takes about a minute.",
    f.interests.length >= 3 ? "Good start. You can add more any time." : `${3 - f.interests.length} more to go`,
    firstStop ? `First stop: ${firstStop.label}` : "Pick at least one",
    "Rounded to about 11 km. Never shown.",
    "Everything here is optional.",
    "You can change all of this later in Settings.",
  ][step];

  return (
    <div className="relative min-h-dvh">
      <div aria-hidden className="ambient" />
      <header className="mx-auto flex max-w-2xl items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-5">
        <Logo size="sm" />
        <span className="tabular text-caption font-medium text-fg-3">Step {step + 1} of {steps.length}</span>
      </header>
      <div className="mx-auto max-w-2xl px-5">
        <ol className="grid grid-cols-6 gap-1.5" aria-label="Progress">
          {STEP_LABELS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className="flex flex-col gap-2">
              <span className="block h-1 overflow-hidden rounded-full bg-surface-3">
                <motion.span className="block h-full bg-accent" initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }} />
              </span>
              <span className={cn("hidden items-center gap-1 text-micro font-semibold sm:flex", i === step ? "text-fg" : "text-fg-3")}>
                {i < step && <Check className="size-3 text-accent" strokeWidth={3} />}
                {label}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <main className="mx-auto max-w-2xl px-5 pt-10 pb-36">
        <AnimatePresence mode="wait">
          <motion.section key={step} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}>
            <h1 className="font-display text-title-1 font-semibold text-balance sm:text-[34px] sm:leading-[1.1]">{steps[step].title}</h1>
            <p className="mt-2 text-body text-fg-2">{steps[step].sub}</p>
            <div className="mt-8">
              {step === S.welcome && <Welcome isMinor={me.isMinor} />}
              {step === S.interests && (
                <div>
                  <InterestPicker value={f.interests} onChange={(v) => set("interests", v)} min={3} max={maxInterests} />
                  {errors.interests && <p className="mt-2 text-caption text-danger">{errors.interests}</p>}
                </div>
              )}
              {step === S.goals && (
                <div className="space-y-7">
                  {GROUPS.map((group) => {
                    const ids = group.ids.filter((id) => !(me.isMinor && id === "create_club"));
                    return (
                      <div key={group.title} role="group" aria-label={group.title}>
                        <p className="text-overline-label mb-3">{group.title}</p>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {ids.map((id) => {
                            const g = GOALS.find((x) => x.id === id)!;
                            const on = f.goals.includes(id);
                            const first = f.goals[0] === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                aria-pressed={on}
                                onClick={() => toggleGoal(id)}
                                className={cn(
                                  "press flex items-start gap-3.5 rounded-[18px] border p-4 text-left transition-colors duration-150",
                                  on ? "border-[color-mix(in_srgb,var(--accent)_55%,transparent)] bg-accent-soft" : "border-line bg-surface/70 hover:border-line-strong hover:bg-surface",
                                )}
                              >
                                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-[12px] transition-colors duration-150 [&_svg]:size-5", on ? "bg-accent-gradient text-white" : "bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]")}>
                                  {GOAL_ICONS[id]}
                                </span>
                                <span className="min-w-0 flex-1 pt-0.5">
                                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-title-3 font-semibold">
                                    {g.label}
                                    {first && f.goals.length > 1 && <span className="rounded-full bg-accent px-1.5 py-px text-[10px] font-semibold tracking-wide text-white uppercase">First</span>}
                                  </span>
                                  <span className="mt-0.5 block text-caption text-fg-2">{g.description}</span>
                                </span>
                                <span aria-hidden className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150", on ? "border-transparent bg-accent text-white" : "border-line-strong")}>
                                  {on && <Check className="size-3" strokeWidth={3} />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  {errors.goals && <p className="text-caption text-danger">{errors.goals}</p>}
                </div>
              )}
              {step === S.location && (
                <div className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CountrySelect value={f.countryCode} onChange={(v) => set("countryCode", v)} error={errors.countryCode} />
                    <Input label="City" value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="Berlin" error={errors.city} autoComplete="address-level2" />
                  </div>
                  <div>
                    <p className="mb-2 text-caption font-semibold text-fg-2">Languages you speak</p>
                    <LanguagePicker value={f.languages} onChange={(v) => set("languages", v)} />
                    {errors.languages && <p className="mt-2 text-caption text-danger">{errors.languages}</p>}
                  </div>
                  <div className="rounded-[16px] border border-line bg-surface/60 p-4">
                    <Switch
                      checked={f.shareLocation}
                      onChange={(v) => set("shareLocation", v)}
                      label={<span className="flex items-center gap-2"><LocateFixed className="size-4 text-accent" /> Use my approximate location</span>}
                      description="Lets you search by distance. Rounded to about 11 km, never shown to anyone. You can remove it anytime."
                    />
                  </div>
                  {me.isMinor && (
                    <Notice icon={<ShieldCheck />}>Your city and age stay hidden from others by default. You&apos;ll only be matched with members aged 13–17.</Notice>
                  )}
                </div>
              )}
              {step === S.picks && <Picks needsGuardian={me.needsGuardian} />}
              {step === S.profile && (
                <div className="space-y-6">
                  <div className="flex items-center gap-5 rounded-[18px] border border-line bg-surface/60 p-4">
                    <AvatarUpload name={me.nickname} url={avatar?.url ?? me.avatarUrl} onUploaded={(m) => setAvatar({ id: m.id, url: m.url })} size={88} />
                    <div className="text-callout text-fg-2">
                      <p className="font-semibold text-fg">Profile photo</p>
                      <p>Optional. Pictures are checked against our guidelines.</p>
                    </div>
                  </div>
                  <Textarea label="About you" optional value={f.bio} onChange={(e) => set("bio", e.target.value)} maxLength={maxBio} counter rows={4} placeholder="Weekend footballer, learning guitar, always up for a board game night…" error={errors.bio} />
                  <Select label="Gender" optional value={f.gender} onChange={(e) => set("gender", e.target.value)} hint="Only used for the optional filter in Find Friends. Never shown on your profile.">
                    <option value="unspecified">Prefer not to say</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="diverse">Diverse</option>
                  </Select>
                </div>
              )}
            </div>
          </motion.section>
        </AnimatePresence>
      </main>
      <footer className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="glass-panel mx-auto flex max-w-2xl items-center gap-2 rounded-[18px] p-2">
          {step > 0 && (
            <Button variant="ghost" size="lg" onClick={() => setStep((s) => s - 1)} aria-label="Back" className="px-3.5" disabled={busy}>
              <ArrowLeft className="size-4" />
            </Button>
          )}
          <p aria-live="polite" className="hidden min-w-0 flex-1 truncate px-2 text-caption text-fg-3 sm:block">{hint}</p>
          {step < S.profile ? (
            <Button size="lg" className="flex-1 sm:min-w-40 sm:flex-none" onClick={() => void next()} loading={busy}>
              {step === S.welcome ? "Let's start" : "Continue"} <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button size="lg" className="flex-1 sm:min-w-40 sm:flex-none" onClick={finish} loading={busy}>Finish</Button>
          )}
        </div>
      </footer>
    </div>
  );
}

/* ─── welcome ──────────────────────────────────────────────────────────── */

function Welcome({ isMinor }: { isMinor: boolean }) {
  const points = [
    { icon: <UserRoundSearch />, title: "Meet people like you", text: "Friends and teammates who share your interests, nearby or online." },
    { icon: <Users />, title: "Join clubs and communities", text: "Verified local clubs, and communities with chats, voice rooms and events." },
    { icon: <CalendarDays />, title: "Go to things together", text: "Activities and events near you, with a group chat once you're in." },
    { icon: <ShieldCheck />, title: "Safe by design", text: isMinor ? "Your age group only, your city and age hidden, and reports reviewed by people." : "Age groups kept apart, privacy controls everywhere, and reports reviewed by people." },
  ];
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {points.map((p, i) => (
        <motion.li
          key={p.title}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 * i, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-start gap-3.5 rounded-[18px] border border-line bg-surface/70 p-4"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-accent-soft text-accent [&_svg]:size-5">{p.icon}</span>
          <span className="min-w-0">
            <span className="block font-semibold">{p.title}</span>
            <span className="mt-0.5 block text-caption text-fg-2">{p.text}</span>
          </span>
        </motion.li>
      ))}
    </ul>
  );
}

/* ─── picked for you ───────────────────────────────────────────────────── */

function Picks({ needsGuardian }: { needsGuardian: boolean }) {
  const { data, error, isLoading } = useSWR<Suggestions>("/api/onboarding/suggestions");
  const toast = useToast();
  const [done, setDone] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);

  const act = async (key: string, run: () => Promise<string>) => {
    setPending(key);
    try {
      const label = await run();
      setDone((d) => ({ ...d, [key]: label }));
    } catch (err) {
      toast.error(err);
    } finally {
      setPending(null);
    }
  };

  if (isLoading) {
    return (
      <div role="status" aria-label="Finding matches" className="space-y-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[72px] rounded-[18px]" />)}
      </div>
    );
  }
  if (error || !data) {
    return <Notice icon={<Sparkles />}>We couldn&apos;t load suggestions right now. You&apos;ll find them in Discover after this step.</Notice>;
  }
  const total = data.people.length + data.communities.length + data.clubs.length + data.events.length;
  if (total === 0) {
    return (
      <div className="rounded-[18px] border border-dashed border-line-strong p-6 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"><HeartHandshake className="size-6" /></span>
        <p className="mt-3 font-semibold">No matches yet{data.city ? ` in ${data.city}` : ""}</p>
        <p className="mx-auto mt-1 max-w-sm text-callout text-fg-2">TOGETHER is growing: as people with your interests join, they&apos;ll show up in Discover. You could also be the first to start a community.</p>
      </div>
    );
  }

  const button = (key: string, idle: ReactNode, run: () => Promise<string>) =>
    done[key] ? (
      <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-success-soft px-3 text-caption font-semibold text-success"><Check className="size-4" />{done[key]}</span>
    ) : (
      <Button size="sm" variant="secondary" className="shrink-0" loading={pending === key} disabled={needsGuardian || (pending !== null && pending !== key)} onClick={() => void act(key, run)}>
        {idle}
      </Button>
    );

  return (
    <div className="space-y-7">
      {needsGuardian && <Notice icon={<ShieldCheck />}>Joining and adding friends opens once your parent or guardian confirms your account.</Notice>}
      {data.communities.length > 0 && (
        <PickGroup title="Communities">
          {data.communities.map((c) => (
            <PickRow
              key={c.id}
              media={<Thumb src={c.avatarUrl} fallback={<Hash className="size-5" />} />}
              title={c.name}
              sub={`${c.category?.name ?? "Community"} · ${c.memberCount} ${c.memberCount === 1 ? "member" : "members"}${c.visibility === "private" ? " · private" : ""}`}
              action={button(`c:${c.id}`, c.visibility === "private" ? "Ask to join" : "Join", async () => {
                const r = await api<{ status: string }>(`/api/communities/${c.slug}/join`, { method: "POST" });
                return r.status === "pending" ? "Requested" : "Joined";
              })}
            />
          ))}
        </PickGroup>
      )}
      {data.people.length > 0 && (
        <PickGroup title="People you may get along with">
          {data.people.map((p) => (
            <PickRow
              key={p.id}
              media={<Avatar src={p.avatarUrl} name={p.nickname} size={44} />}
              title={p.displayName || p.nickname}
              sub={p.reason}
              action={button(`p:${p.id}`, <><UserPlus className="size-4" /> Add</>, async () => {
                await api("/api/friends/requests", { body: { targetId: p.id, source: "search" } });
                return "Request sent";
              })}
            />
          ))}
        </PickGroup>
      )}
      {data.clubs.length > 0 && (
        <PickGroup title="Clubs">
          {data.clubs.map((c) => (
            <PickRow
              key={c.id}
              media={<Thumb src={c.logoUrl} fallback={<BadgeCheck className="size-5" />} />}
              title={c.name}
              sub={`${c.category?.name ?? "Club"} · ${c.city} · verified`}
              action={button(`k:${c.id}`, c.membershipMode === "approval" ? "Ask to join" : "Join", async () => {
                const r = await api<{ status: string }>(`/api/clubs/${c.slug}/join`, { body: {} });
                return r.status === "pending" ? "Requested" : "Joined";
              })}
            />
          ))}
        </PickGroup>
      )}
      {data.events.length > 0 && (
        <PickGroup title={`Coming up${data.city ? ` in ${data.city}` : ""}`}>
          {data.events.map((e) => (
            <PickRow
              key={e.id}
              media={<span className="flex size-11 items-center justify-center rounded-[13px] bg-accent-soft text-accent"><CalendarDays className="size-5" /></span>}
              title={e.title}
              sub={<><MapPin className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />{dateTime(e.startsAt)} · {e.venueName}</>}
              action={
                e.viewer.saved || done[`e:${e.id}`] ? (
                  <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-success-soft px-3 text-caption font-semibold text-success"><BookmarkCheck className="size-4" />Saved</span>
                ) : (
                  button(`e:${e.id}`, <><Bookmark className="size-4" /> Save</>, async () => {
                    await api(`/api/events/${e.id}/save`, { method: "POST" });
                    return "Saved";
                  })
                )
              }
            />
          ))}
        </PickGroup>
      )}
    </div>
  );
}

function PickGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <p className="text-overline-label mb-3">{title}</p>
      <ul className="space-y-2">{children}</ul>
    </div>
  );
}

function PickRow({ media, title, sub, action }: { media: ReactNode; title: string; sub: ReactNode; action: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-[18px] border border-line bg-surface/70 p-3">
      <span className="shrink-0">{media}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block truncate text-caption text-fg-2">{sub}</span>
      </span>
      {action}
    </li>
  );
}

function Thumb({ src, fallback }: { src: string | null; fallback: ReactNode }) {
  return (
    <span className="flex size-11 items-center justify-center overflow-hidden rounded-[13px] bg-accent-soft text-accent">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" className="size-full object-cover" /> : fallback}
    </span>
  );
}
