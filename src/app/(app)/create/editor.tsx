"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { AnimatePresence, motion } from "motion/react";
import {
  CalendarPlus, ChevronRight, CircleHelp, Clapperboard, Image as ImageIcon, Loader2, Megaphone, PenLine, Plus, ShieldCheck, Sparkles, Trophy, Users, X, Info, Hash,
} from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, Chip, Input, Notice, Select, Textarea } from "@/components/ui/core";
import { SimilarQuestions } from "@/components/questions";
import { useInterests, useUploader } from "@/components/pickers";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { toLocalInput } from "@/lib/format";
import { POST_TYPES, QUESTION_CATEGORIES, QUESTION_CATEGORY_KEYS, SKILL_LEVELS, TEAM_POST_TYPES, type PostType, type QuestionCategory } from "@/lib/constants";
import type { ClubSummary, CommunitySummary, MediaItem } from "@/lib/types";

type Quota = { plan: string; used: number; limit: number | null; remaining: number | null; nextSlotAt: string | null };
type Errors = Record<string, string>;

const ICONS: Record<PostType, React.ReactNode> = {
  text: <PenLine />,
  question: <CircleHelp />,
  photo: <ImageIcon />,
  video: <Clapperboard />,
  teammates: <Users />,
  football_team: <Trophy />,
  event_participants: <CalendarPlus />,
  community_announcement: <Megaphone />,
  community_post: <Hash />,
  club_announcement: <ShieldCheck />,
};

export function Editor({ initialType, communityId, clubId, initialCategory = null }: { initialType: PostType | null; communityId: string | null; clubId: string | null; initialCategory?: { id: string; label: string } | null }) {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const interests = useInterests();
  const { data: quota } = useSWR<Quota>("/api/posts/quota");
  const { data: comms } = useSWR<{ items: CommunitySummary[] }>("/api/communities?mine=1");
  const { data: clubs } = useSWR<{ items: ClubSummary[] }>("/api/clubs?mine=1");
  const myCommunities = (comms?.items ?? []).filter((c) => c.myStatus === "active" && (c.myRole === "owner" || c.myRole === "moderator"));
  /** Communities this member may post in: active membership, and members may post unless the community limits posting to moderators. */
  const postableCommunities = (comms?.items ?? []).filter((c) => c.myStatus === "active" && (c.postPolicy !== "moderators" || c.myRole === "owner" || c.myRole === "moderator"));
  const myClubs = (clubs?.items ?? []).filter((c) => (c.myRole === "owner" || c.myRole === "manager") && c.status === "verified" && c.planActive);

  const [type, setType] = useState<PostType | null>(initialType);
  const [f, setF] = useState({
    title: "",
    body: "",
    categoryId: initialCategory?.id ?? (initialType === "football_team" ? "football" : ""),
    city: "",
    visibility: "everyone",
    communityId: communityId ?? "",
    clubId: clubId ?? "",
    activity: initialCategory?.label ?? (initialType === "football_team" ? "Football" : ""),
    spots: "",
    ageMin: me.isMinor ? "13" : "18",
    ageMax: me.isMinor ? "17" : "",
    skillLevel: "any",
    scheduleText: "",
    eventAt: "",
  });
  const [tags, setTags] = useState<string[]>([]);
  const [questionCategory, setQuestionCategory] = useState<QuestionCategory>("other");
  // Similar questions are looked up once the title stops changing for a moment.
  const [askedTitle, setAskedTitle] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [limitHit, setLimitHit] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const isTeam = !!type && TEAM_POST_TYPES.includes(type);
  const counts = type !== "club_announcement";
  const outOfPosts = counts && quota?.remaining === 0;
  const available = useMemo(() => {
    const base: PostType[] = ["text", "question", "photo", "video", "teammates", "football_team", "event_participants"];
    if (postableCommunities.length) base.push("community_post");
    if (myCommunities.length) base.push("community_announcement");
    if (myClubs.length) base.push("club_announcement");
    return base;
  }, [postableCommunities.length, myCommunities.length, myClubs.length]);

  const pick = (t: PostType) => {
    setType(t);
    setErrors({});
    if (t === "football_team") setF((x) => ({ ...x, activity: x.activity || "Football", categoryId: x.categoryId || "football" }));
    if (t === "video") setMedia((m) => m.filter((x) => x.kind === "video").slice(0, 1));
    if (t === "photo") setMedia((m) => m.filter((x) => x.kind === "image"));
  };

  const addTag = (raw: string) => {
    const t = raw.trim().toLowerCase().replace(/^#/, "");
    if (!t) return;
    if (!/^[\p{L}\p{N}_-]{2,30}$/u.test(t)) return setErrors((e) => ({ ...e, tags: "Tags: 2–30 letters, numbers, _ or -" }));
    setErrors((e) => {
      const n = { ...e };
      delete n.tags;
      return n;
    });
    setTags((x) => (x.includes(t) || x.length >= 10 ? x : [...x, t]));
    setTagDraft("");
  };

  const submit = async () => {
    if (!type) return;
    const e: Errors = {};
    if (isTeam && f.title.trim().length < 3) e.title = "Add a title (3+ characters)";
    if (f.title.trim() && f.title.trim().length < 3) e.title = "Title: at least 3 characters";
    if (type === "text" && !f.body.trim() && !f.title.trim() && !media.length) e.body = "Write something";
    if (type === "question" && f.title.trim().length < 5) e.title = "Write your question (5+ characters)";
    if (type === "photo" && !media.length) e.media = "Add at least one photo";
    if (type === "video" && media.length !== 1) e.media = "Add one video";
    if (type === "community_post" && !f.body.trim() && !f.title.trim() && !media.length) e.body = "Write something";
    if ((type === "community_announcement" || type === "community_post") && !f.communityId) e.communityId = "Choose a community";
    if (type === "club_announcement" && !f.clubId) e.clubId = "Choose a club";
    if (isTeam && f.ageMin && f.ageMax && Number(f.ageMin) > Number(f.ageMax)) e.ageMax = "Must be at least the minimum age";
    if (isTeam && f.eventAt && new Date(f.eventAt).getTime() < Date.now()) e.eventAt = "Pick a time in the future";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const body = {
        type,
        title: f.title.trim() || undefined,
        body: f.body.trim(),
        categoryId: f.categoryId || null,
        ...(type === "question" ? { questionCategory } : {}),
        tags,
        city: f.city.trim() || undefined,
        visibility: f.visibility,
        mediaIds: media.map((m) => m.id),
        communityId: type === "community_announcement" || type === "community_post" ? f.communityId : undefined,
        clubId: type === "club_announcement" ? f.clubId : undefined,
        ...(isTeam
          ? {
              activity: f.activity.trim() || undefined,
              spots: f.spots ? Number(f.spots) : undefined,
              ageMin: f.ageMin ? Number(f.ageMin) : undefined,
              ageMax: f.ageMax ? Number(f.ageMax) : undefined,
              skillLevel: f.skillLevel,
              scheduleText: f.scheduleText.trim() || undefined,
              eventAt: f.eventAt ? new Date(f.eventAt).toISOString() : undefined,
            }
          : {}),
      };
      const r = await api<{ id: string }>("/api/posts", { body });
      toast.success("Posted!");
      router.replace(`/post/${r.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) setLimitHit(err.message);
      else if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error(err);
      setBusy(false);
    }
  };

  const ageBounds = me.isMinor ? { min: 13, max: 17 } : { min: 18, max: 99 };

  return (
    <>
      <PageHeader width="sm" title="Create" subtitle={type ? POST_TYPES[type].label : "What do you want to share?"} back />
      <PageBody width="sm" className="space-y-5">
        {(limitHit || outOfPosts) && (
          <Notice tone="warning" icon={<Sparkles />}>
            {limitHit ?? "You've used all your posts for this week."}{" "}
            <Link href="/premium" className="font-semibold text-accent">See plans</Link>
          </Notice>
        )}
        {me.needsGuardian && <Notice tone="warning">Posting unlocks once your parent or guardian has confirmed your account.</Notice>}

        {/* First the choice as a readable list, afterwards as a compact row above the form. */}
        <div className={type ? "flex flex-wrap gap-1.5" : "frame px-4 sm:px-5"} role="group" aria-label="What do you want to share?">
          {available.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => pick(t)}
              aria-pressed={type === t}
              className={cn(
                "group text-left transition-colors",
                type
                  ? cn("inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-caption font-semibold [&_svg]:size-4", type === t ? "bg-fg text-bg" : "bg-surface-2 text-fg-2 hover:text-fg")
                  : "flex w-full items-center gap-4 border-b border-line py-4 last:border-b-0 [&_svg]:size-[22px]",
              )}
            >
              <span aria-hidden className={cn("shrink-0", !type && "text-fg-2 transition-colors group-hover:text-accent")}>{ICONS[t]}</span>
              {type ? POST_TYPES[t].label : (
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold">{POST_TYPES[t].label}</span>
                  <span className="block text-caption text-fg-2">{POST_TYPES[t].description}</span>
                </span>
              )}
              {!type && <ChevronRight aria-hidden className="size-4! shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5" />}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          {type && (
            <motion.div key={isTeam ? "team" : "post"} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              <div className="space-y-5">
                {(type === "community_announcement" || type === "community_post") && (
                  <Select
                    label="Community"
                    value={f.communityId}
                    onChange={(e) => set("communityId", e.target.value)}
                    error={errors.communityId}
                    hint={type === "community_post" ? "Only people who can see this community will see the post." : undefined}
                    data-testid="post-community"
                  >
                    <option value="">Choose a community</option>
                    {(type === "community_post" ? postableCommunities : myCommunities).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}
                {type === "club_announcement" && (
                  <Select label="Club" value={f.clubId} onChange={(e) => set("clubId", e.target.value)} error={errors.clubId} hint="Club announcements don't count towards your weekly posts.">
                    <option value="">Choose a club</option>
                    {myClubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}
                <Input
                  label={type === "question" ? "Your question" : "Title"}
                  optional={!isTeam && type !== "question"}
                  value={f.title}
                  onChange={(e) => set("title", e.target.value)}
                  maxLength={120}
                  error={errors.title}
                  placeholder={type === "question" ? "Where can beginners play padel in Bamberg?" : type === "football_team" ? "Need 2 players for Sunday 5-a-side" : isTeam ? "Looking for a duo partner tonight" : "Give it a headline"}
                />
                {type === "question" && (
                  <>
                    <TitleWatcher title={f.title} onSettle={setAskedTitle} />
                    <div role="group" aria-label="Category">
                      <p className="mb-2 text-callout font-semibold">Category</p>
                      <div className="flex flex-wrap gap-1.5">
                        {QUESTION_CATEGORY_KEYS.map((k) => <Chip key={k} selected={questionCategory === k} onClick={() => setQuestionCategory(k)}>{QUESTION_CATEGORIES[k]}</Chip>)}
                      </div>
                    </div>
                    <SimilarQuestions title={askedTitle} />
                  </>
                )}
                <Textarea
                  label={isTeam || type === "question" ? "Details" : "Text"}
                  optional={type !== "text"}
                  value={f.body}
                  onChange={(e) => set("body", e.target.value)}
                  maxLength={3000}
                  counter
                  rows={isTeam ? 4 : 6}
                  error={errors.body}
                  placeholder={isTeam ? "What you're planning, where roughly (no exact address), what to bring…" : type === "question" ? "Anything that helps people answer (optional)" : "What's on your mind?"}
                />

                {(type === "photo" || type === "video" || type === "text" || type === "question" || type.endsWith("announcement") || type === "community_post") && (
                  <MediaField type={type} media={media} setMedia={setMedia} error={errors.media ?? errors.mediaIds} />
                )}

                {isTeam && (
                  <div className="space-y-4 border-t border-line pt-5">
                    <h2 className="text-title-3 font-bold">Team details</h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Input label="Activity" optional value={f.activity} onChange={(e) => set("activity", e.target.value)} maxLength={60} placeholder="Football, Valorant, Climbing…" />
                      <Input label="Spots" optional type="number" inputMode="numeric" min={1} max={100} value={f.spots} onChange={(e) => set("spots", e.target.value)} placeholder="e.g. 2" error={errors.spots} />
                      <Input label="Min age" type="number" inputMode="numeric" min={ageBounds.min} max={ageBounds.max} value={f.ageMin} onChange={(e) => set("ageMin", e.target.value)} error={errors.ageMin} />
                      <Input label="Max age" optional={!me.isMinor} type="number" inputMode="numeric" min={ageBounds.min} max={ageBounds.max} value={f.ageMax} onChange={(e) => set("ageMax", e.target.value)} error={errors.ageMax} />
                      <Select label="Skill level" value={f.skillLevel} onChange={(e) => set("skillLevel", e.target.value)}>
                        {Object.entries(SKILL_LEVELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                      </Select>
                      <Input label="Date and time" optional type="datetime-local" min={toLocalInput(new Date())} value={f.eventAt} onChange={(e) => set("eventAt", e.target.value)} error={errors.eventAt} />
                    </div>
                    <Input label="Schedule" optional value={f.scheduleText} onChange={(e) => set("scheduleText", e.target.value)} maxLength={120} placeholder="Every Sunday 10:00, or evenings after 19:00" />
                    <p className="flex gap-2 text-caption text-fg-3">
                      <Info className="mt-0.5 size-4 shrink-0" />
                      {me.isMinor ? "Teen posts are only shown to members aged 13–17." : "Team posts are only shown to adults (18+). Minors never see them."} You decide who joins; accepted people get a group chat.
                    </p>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Select label="Category" optional value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)} error={errors.categoryId}>
                    <option value="">No category</option>
                    {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </Select>
                  <Input label="City" optional value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={80} placeholder="Defaults to your city" />
                </div>

                <div>
                  <p className="mb-1.5 text-caption font-semibold text-fg-2">Tags <span className="font-normal text-fg-3">(optional, up to 10)</span></p>
                  <div className={cn("flex min-h-11 flex-wrap items-center gap-1.5 rounded-field border bg-surface px-2 py-1.5 focus-within:border-accent", errors.tags ? "border-danger" : "border-line")}>
                    {tags.map((t) => (
                      <span key={t} className="inline-flex h-7 items-center gap-1 rounded-full bg-accent-soft pr-1 pl-2.5 text-caption font-semibold text-accent">
                        #{t}
                        <button type="button" aria-label={`Remove ${t}`} onClick={() => setTags((x) => x.filter((y) => y !== t))} className="flex size-5 items-center justify-center rounded-full hover:bg-accent/15"><X className="size-3" /></button>
                      </span>
                    ))}
                    <input
                      value={tagDraft}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (/[\s,]$/.test(v)) addTag(v.slice(0, -1));
                        else setTagDraft(v);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addTag(tagDraft);
                        } else if (e.key === "Backspace" && !tagDraft && tags.length) setTags((x) => x.slice(0, -1));
                      }}
                      onBlur={() => tagDraft && addTag(tagDraft)}
                      disabled={tags.length >= 10}
                      placeholder={tags.length ? "" : "weekend, berlin, beginners"}
                      className="h-8 min-w-24 flex-1 bg-transparent px-1.5 text-body outline-none"
                    />
                  </div>
                  {errors.tags && <p className="mt-1.5 text-caption text-danger">{errors.tags}</p>}
                </div>

                {!(type === "community_announcement" || type === "community_post") && (
                  <Select label="Who can see this" value={f.visibility} onChange={(e) => set("visibility", e.target.value)}>
                    <option value="everyone">Everyone {me.isMinor ? "(13–17)" : ""}</option>
                    <option value="friends">Friends only</option>
                    <option value="only_me">Only me (draft)</option>
                  </Select>
                )}

                <Button size="lg" variant="accent" block loading={busy} disabled={me.needsGuardian || (outOfPosts && counts)} onClick={submit}>
                  Publish
                </Button>
                <p className="text-caption text-fg-3">
                  By posting you agree to the <Link href="/legal/guidelines" className="text-accent">Community Guidelines</Link>. Don&apos;t share exact addresses or phone numbers publicly.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {quota && counts && <QuotaBar quota={quota} />}
      </PageBody>
    </>
  );
}

function QuotaBar({ quota }: { quota: Quota }) {
  if (quota.limit === null) return <p className="text-callout text-fg-2">Unlimited posts with Premium.</p>;
  const pct = Math.min(100, (quota.used / quota.limit) * 100);
  return (
    <div className="border-t border-line pt-4">
      <div className="flex items-center justify-between gap-4 text-callout">
        <span><strong className="font-semibold">{quota.remaining} of {quota.limit}</strong> <span className="text-fg-2">posts left this week</span></span>
        <Link href="/premium" className="tap font-semibold text-accent hover:underline">Post more</Link>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-3">
        <div className={cn("h-full rounded-full transition-all", pct >= 100 ? "bg-warning" : "bg-accent")} style={{ width: `${pct}%` }} />
      </div>
      {quota.nextSlotAt && <p className="mt-1.5 text-micro text-fg-3">Next post possible {new Date(quota.nextSlotAt).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })}</p>}
    </div>
  );
}

function MediaField({ type, media, setMedia, error }: { type: PostType; media: MediaItem[]; setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>; error?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const kinds: ("image" | "video")[] = type === "video" ? ["video"] : type === "photo" ? ["image"] : ["image", "video"];
  const { upload, progress } = useUploader("post", kinds);
  const hasVideo = media.some((m) => m.kind === "video");
  const max = hasVideo || type === "video" ? 1 : 10;
  const full = media.length >= max;
  const accept = kinds.map((k) => (k === "image" ? "image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif" : "video/mp4,video/webm,video/quicktime")).join(",");
  return (
    <div>
      <p className="mb-1.5 text-caption font-semibold text-fg-2">
        {type === "video" ? "Video" : type === "photo" ? "Photos" : "Photo or video"}{" "}
        {type !== "photo" && type !== "video" && <span className="font-normal text-fg-3">(optional)</span>}
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {media.map((m) => (
          <div key={m.id} className="relative aspect-square overflow-hidden rounded-2xl bg-surface-2">
            {m.kind === "video" ? (
              <video src={m.url} className="size-full object-cover" muted playsInline preload="metadata" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.url} alt="" className="size-full object-cover" />
            )}
            <button type="button" aria-label="Remove" onClick={() => setMedia((x) => x.filter((y) => y.id !== m.id))} className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-full bg-black/60 text-white">
              <X className="size-4" />
            </button>
            {m.kind === "video" && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 text-[11px] font-semibold text-white">Video</span>}
          </div>
        ))}
        {!full && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={progress !== null}
            className={cn("flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border border-dashed text-caption font-semibold text-fg-2 transition hover:bg-surface-2", error ? "border-danger" : "border-line-strong")}
          >
            {progress !== null ? <><Loader2 className="size-5 icon-loading" />{Math.round(progress * 100)}%</> : <><Plus className="size-5" />Add</>}
          </button>
        )}
      </div>
      {error && <p className="mt-1.5 text-caption text-danger">{error}</p>}
      <p className="mt-1.5 text-micro text-fg-3">{type === "video" ? "MP4, WebM or MOV, up to 50 MB." : "Up to 10 photos (10 MB each), or one video."} Pictures are checked automatically.</p>
      <input
        ref={input}
        type="file"
        hidden
        multiple={type !== "video"}
        accept={accept}
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          let current = media;
          for (const file of files) {
            if (current.some((y) => y.kind === "video") || current.length >= 10) break;
            const m = await upload(file);
            if (!m) continue;
            current = m.kind === "video" ? [m] : [...current, m];
            setMedia(current);
            if (m.kind === "video") break;
          }
        }}
      />
    </div>
  );
}

/** Reports the title once typing pauses, so similar questions aren't looked up on every key. */
function TitleWatcher({ title, onSettle }: { title: string; onSettle: (t: string) => void }) {
  useEffect(() => {
    const t = setTimeout(() => onSettle(title.trim()), 450);
    return () => clearTimeout(t);
  }, [title, onSettle]);
  return null;
}
