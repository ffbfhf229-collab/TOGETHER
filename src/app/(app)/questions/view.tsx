"use client";

import { useEffect, useState } from "react";
import useSWRInfinite from "swr/infinite";
import { HelpCircle, Search, SlidersHorizontal } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, ButtonLink, Chip, Empty, ErrorState, Input, Select, Skeleton } from "@/components/ui/core";
import { QuestionRow } from "@/components/questions";
import { QUESTION_CATEGORIES, type QuestionCategory } from "@/lib/constants";
import { LANGUAGES } from "@/lib/geo";
import type { Post } from "@/lib/types";

export type QuestionFilter = "all" | "unanswered" | "answered" | "accepted";
type Page = { items: Post[]; nextOffset: number | null };

const FILTERS: { id: QuestionFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unanswered", label: "Unanswered" },
  { id: "answered", label: "Answered" },
  { id: "accepted", label: "Solved" },
];

/** Browse what people ask: search, category, answer state and the asker's language, all in the URL so a filtered list can be shared. */
export function QuestionsView({ category: initialCategory, status: initialStatus, q: initialQ }: { category: QuestionCategory | null; status: QuestionFilter; q: string }) {
  const [category, setCategory] = useState<QuestionCategory | null>(initialCategory);
  const [status, setStatus] = useState<QuestionFilter>(initialStatus);
  const [lang, setLang] = useState("");
  const [text, setText] = useState(initialQ);
  const [q, setQ] = useState(initialQ);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (category) p.set("category", category);
    if (status !== "all") p.set("status", status);
    if (q) p.set("q", q);
    const s = p.toString();
    window.history.replaceState(null, "", s ? `/questions?${s}` : "/questions");
  }, [category, status, q]);

  const base = new URLSearchParams();
  if (category) base.set("category", category);
  base.set("status", status);
  if (lang) base.set("lang", lang);
  if (q) base.set("q", q);
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<Page>((i, prev) =>
    prev && prev.nextOffset === null ? null : `/api/questions?${base.toString()}&offset=${i === 0 ? 0 : prev!.nextOffset}`,
  );
  const items = data?.flatMap((p) => p.items) ?? [];
  const hasMore = !!data && data[data.length - 1]?.nextOffset !== null;
  const loadingMore = size > 0 && data && typeof data[size - 1] === "undefined";
  const filtered = !!(category || status !== "all" || lang || q);

  const ask = <ButtonLink href="/create?type=question" size="sm">Ask a question</ButtonLink>;

  return (
    <>
      <PageHeader title="Questions" width="lg" actions={ask} />
      <PageBody width="lg" className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
        <aside className="space-y-5 lg:sticky lg:top-20 lg:self-start" aria-label="Filters">
          <Input
            type="search"
            aria-label="Search questions"
            placeholder="Search questions"
            value={text}
            onChange={(e) => setText(e.target.value)}
            leading={<Search className="size-4" />}
            maxLength={80}
          />
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Answers">
            {FILTERS.map((f) => (
              <Chip key={f.id} selected={status === f.id} onClick={() => setStatus(f.id)}>{f.label}</Chip>
            ))}
          </div>
          <div>
            <p className="mb-2 text-caption font-semibold tracking-wide text-fg-3 uppercase">Category</p>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Category">
              <Chip selected={!category} onClick={() => setCategory(null)}>Everything</Chip>
              {Object.entries(QUESTION_CATEGORIES).map(([k, v]) => (
                <Chip key={k} selected={category === k} onClick={() => setCategory(category === k ? null : (k as QuestionCategory))}>{v}</Chip>
              ))}
            </div>
          </div>
          <Select label="Asked in" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="">Any language</option>
            {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </Select>
          <ButtonLink href="/settings?tab=feed" variant="ghost" size="sm" className="hidden lg:inline-flex">
            <SlidersHorizontal className="size-4" /> Tune your feed
          </ButtonLink>
        </aside>

        <section className="mt-6 lg:mt-0" aria-label="Questions" aria-busy={isLoading}>
          {error && !data ? (
            <ErrorState error={error} retry={() => mutate()} />
          ) : isLoading ? (
            <div className="divide-y divide-line">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="flex gap-4 py-5">
                  <Skeleton className="size-12 shrink-0 rounded-2xl" />
                  <div className="flex-1 space-y-2.5">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3.5 w-full" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <Empty
              icon={<HelpCircle />}
              title={filtered ? "Nothing matches yet" : "No questions yet"}
              text={filtered ? "Try another category or fewer words — or be the first to ask it." : "Ask the first one. Someone here knows the answer."}
              action={ask}
            />
          ) : (
            <>
              <ul className="divide-y divide-line">
                {items.map((p) => <li key={p.id}><QuestionRow post={p} /></li>)}
              </ul>
              {hasMore && (
                <div className="flex justify-center py-6">
                  <Button variant="secondary" loading={!!loadingMore} onClick={() => setSize(size + 1)}>Load more</Button>
                </div>
              )}
            </>
          )}
        </section>
      </PageBody>
    </>
  );
}
