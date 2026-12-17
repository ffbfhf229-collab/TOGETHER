"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import useSWRInfinite from "swr/infinite";
import { CheckCircle2, ChevronDown, ImagePlus, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, ErrorState, Input, Skeleton, Textarea } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { FEEDBACK_CATEGORIES, FEEDBACK_CATEGORY_KEYS, FEEDBACK_SCREENSHOT_MAX_MB, FEEDBACK_STATUSES, type FeedbackCategory, type FeedbackItem, type FeedbackStatus } from "@/lib/feedback";
import { dateOnly, timeAgo } from "@/lib/format";

type Page = { items: FeedbackItem[]; nextCursor: string | null };

const STATUS_DOT: Record<FeedbackStatus, string> = {
  received: "bg-fg-3", under_review: "bg-warning", planned: "bg-accent", in_progress: "bg-accent", completed: "bg-success", declined: "bg-fg-3",
};

/** Ideas, bugs and opinions go to the team; what happened to them comes back here. */
export function FeedbackView({ about, from }: { about: FeedbackCategory | null; from: string }) {
  const list = useSWRInfinite<Page>((i, prev) => (prev && !prev.nextCursor ? null : `/api/feedback${i ? `?cursor=${encodeURIComponent(prev!.nextCursor!)}` : ""}`));
  const [sent, setSent] = useState<FeedbackItem | null>(null);
  return (
    <>
      <PageHeader width="lg" title="Feedback Center" subtitle="Tell us what's broken, missing or good. The team reads all of it." bell />
      <PageBody width="lg">
        <div className="grid items-start gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          {sent ? (
            <Sent onAgain={() => setSent(null)} />
          ) : (
            <Form about={about} from={from} onSent={(item) => { setSent(item); void list.mutate(); }} />
          )}
          <History {...list} />
        </div>
      </PageBody>
    </>
  );
}

function Form({ about, from, onSent }: { about: FeedbackCategory | null; from: string; onSent: (i: FeedbackItem) => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<FeedbackCategory | null>(about);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const choose = (f?: File) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return void toast.error(new Error("Please choose a picture."));
    if (f.size > FEEDBACK_SCREENSHOT_MAX_MB * 1024 * 1024) return void toast.error(new Error(`The screenshot can be up to ${FEEDBACK_SCREENSHOT_MAX_MB} MB.`));
    setShot({ file: f, url: URL.createObjectURL(f) });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!category) found.category = "Choose what it's about.";
    if (description.trim().length < 10) found.description = "Please describe it in a few words (10+ characters).";
    setErrors(found);
    if (Object.keys(found).length) return;
    const form = new FormData();
    form.set("category", category!);
    form.set("title", title);
    form.set("description", description);
    if (from) form.set("page", from);
    if (shot) form.set("screenshot", shot.file);
    setBusy(true);
    try {
      onSent((await api<{ item: FeedbackItem }>("/api/feedback", { body: form })).item);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error(err);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="frame frame-hero space-y-7 p-5 sm:p-7">
      <fieldset>
        <legend className="mb-2 text-title-3 font-bold">What is it about?</legend>
        <div className="grid gap-2">
          {FEEDBACK_CATEGORY_KEYS.map((c) => (
            <label key={c} className="group press flex cursor-pointer items-center gap-3.5 rounded-[16px] border border-[var(--card-edge)] px-3.5 py-3 transition-[background-color,border-color] hover:border-line-strong has-[:checked]:border-[color-mix(in_srgb,var(--accent)_45%,transparent)] has-[:checked]:bg-accent-soft">
              <input type="radio" name="category" value={c} checked={category === c} onChange={() => { setCategory(c); setErrors((e) => ({ ...e, category: "" })); }} className="peer sr-only" />
              <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-line-strong transition-colors group-hover:border-fg-3 peer-checked:border-accent peer-checked:[&>span]:scale-100 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-accent">
                <span className="size-2.5 scale-0 rounded-full bg-accent transition-transform" />
              </span>
              <span>
                <span className="block text-body font-semibold">{FEEDBACK_CATEGORIES[c].label}</span>
                <span className="block text-callout text-fg-2">{FEEDBACK_CATEGORIES[c].hint}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.category && <p role="alert" className="mt-1.5 text-caption text-danger">{errors.category}</p>}
      </fieldset>

      <Textarea label="What happened, or what would you like?" rows={6} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} error={errors.description} hint={category === "bug" ? "What did you do, what did you expect, and what happened instead?" : undefined} />
      <Input label="Title" optional maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} />

      <div>
        <p className="mb-2 flex justify-between text-caption font-semibold">Screenshot <span className="text-micro font-normal text-fg-3">Optional</span></p>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Screenshot" className="sr-only" tabIndex={-1} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        {shot ? (
          <div className="relative inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shot.url} alt="The screenshot you chose" className="max-h-56 max-w-full rounded-field" />
            <Button type="button" variant="glass" size="icon-sm" aria-label="Remove screenshot" className="absolute top-2 right-2" onClick={() => setShot(null)}><X /></Button>
          </div>
        ) : (
          <Button type="button" variant="secondary" onClick={() => file.current?.click()}><ImagePlus /> Add a picture</Button>
        )}
        <p className="mt-2 text-caption text-fg-3">Only you and the team can see it. Cover anything private first.</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button type="submit" size="lg" loading={busy}>Send feedback</Button>
        <p className="max-w-[38ch] text-caption text-fg-3">Is it about another person or your safety? Use <Link href="/safety" className="font-semibold text-fg-2 underline-offset-4 hover:underline">Safety and support</Link> instead.</p>
      </div>
    </form>
  );
}

function Sent({ onAgain }: { onAgain: () => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <section role="status" className="frame frame-hero animate-fade-in p-6 sm:p-8">
      <CheckCircle2 aria-hidden className="celebrate size-11 text-success drop-shadow-[0_0_18px_var(--success)]" strokeWidth={1.75} />
      <h2 ref={head} tabIndex={-1} className="mt-4 text-title-1 outline-none">Thank you, we&apos;ve got it.</h2>
      <p className="mt-3 max-w-[48ch] text-body text-fg-2">It&apos;s in the team&apos;s list now. You&apos;ll get a notification when its status changes or somebody answers.</p>
      <Button className="mt-6" variant="secondary" onClick={onAgain}>Send something else</Button>
    </section>
  );
}

function History({ data, error, size, setSize, isValidating, mutate }: ReturnType<typeof useSWRInfinite<Page>>) {
  const items = data?.flatMap((d) => d.items) ?? [];
  return (
    <section aria-labelledby="my-feedback">
      <h2 id="my-feedback" className="text-title-3 font-bold">Your feedback so far</h2>
      {error && !data ? <ErrorState error={error} retry={() => mutate()} /> : !data ? (
        <div role="status" aria-label="Loading your feedback" className="mt-4 space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-field" />)}</div>
      ) : !items.length ? (
        <p className="mt-2 max-w-[44ch] text-body text-fg-2">Nothing yet. Once you&apos;ve sent something, you can follow here what becomes of it.</p>
      ) : (
        <ul className="frame stagger mt-4 divide-y divide-line px-5">{items.map((i) => <Entry key={i.id} item={i} />)}</ul>
      )}
      {!!data?.[data.length - 1]?.nextCursor && <Button variant="secondary" className="mt-5" loading={isValidating} onClick={() => setSize(size + 1)}>Show older</Button>}
    </section>
  );
}

function Entry({ item }: { item: FeedbackItem }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const status = FEEDBACK_STATUSES[item.status];
  const steps = item.events.filter((e) => e.kind !== "moderated" && e.kind !== "restored");
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((v) => !v)} className="group flex w-full items-start gap-3 py-4 text-left">
        <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", STATUS_DOT[item.status])} />
        <span className="min-w-0 flex-1">
          <span className={cn("block text-body font-semibold break-words", !open && "line-clamp-2")}>{item.title || item.description}</span>
          <span className="mt-0.5 block text-callout text-fg-2"><span className="font-semibold text-fg">{status.label}</span> · {FEEDBACK_CATEGORIES[item.category].label} · {timeAgo(item.createdAt)}</span>
        </span>
        <ChevronDown aria-hidden className={cn("mt-1 size-5 shrink-0 text-fg-3 transition-transform", open && "rotate-180")} />
      </button>
      <div id={panel} hidden={!open} className="pb-6 pl-5">
        {item.title && <p className="text-body break-words whitespace-pre-wrap">{item.description}</p>}
        {item.hasScreenshot && (
          <a href={`/api/feedback/${item.id}/screenshot`} target="_blank" rel="noreferrer" className="mt-3 inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {open && <img src={`/api/feedback/${item.id}/screenshot`} alt="Your screenshot" className="max-h-44 rounded-field" />}
          </a>
        )}
        {item.useful && <p className="mt-3 text-callout font-semibold text-success">The team marked this as especially useful. Thank you!</p>}
        <ol className="mt-4 space-y-4">
          {steps.map((e) => (
            <li key={e.id} className="text-callout">
              <p className="text-fg-2">
                <span className="font-semibold text-fg">{e.kind === "reply" ? "Answer from the team" : e.kind === "useful" ? "Marked as useful" : e.toStatus ? FEEDBACK_STATUSES[e.toStatus].label : "Received"}</span> · {dateOnly(e.createdAt)}
              </p>
              {e.message && <p className="mt-0.5 text-body break-words whitespace-pre-wrap">{e.message}</p>}
            </li>
          ))}
        </ol>
      </div>
    </li>
  );
}
