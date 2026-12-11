"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import useSWR from "swr";
import { CalendarDays, ChevronLeft, ChevronRight, Video } from "lucide-react";
import { Button, Empty, ErrorState, IconButton, Skeleton } from "@/components/ui/core";
import { EventCard } from "@/components/groups";
import { cn } from "@/lib/cn";
import type { EventItem } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * Month calendar for the events list: the same filters, every event that
 * starts in the six weeks on screen (local time), and the chosen day's events
 * underneath. Arrow keys move between days; Page Up/Down change the month.
 */
export function EventCalendar({ filters }: { filters: URLSearchParams }) {
  const today = useMemo(() => new Date(), []);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState<Date>(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const grid = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);

  // Six full weeks starting on the Monday on or before the 1st.
  const start = addDays(month, -((month.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const end = addDays(start, 42);

  const params = new URLSearchParams(filters);
  params.delete("past");
  params.set("from", start.toISOString());
  params.set("to", end.toISOString());
  const { data, error, isLoading, mutate } = useSWR<{ items: EventItem[] }>(`/api/events?${params}`, { keepPreviousData: true });

  const byDay = useMemo(() => {
    const m = new Map<string, EventItem[]>();
    for (const e of data?.items ?? []) {
      const k = dayKey(new Date(e.startsAt));
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return m;
  }, [data]);

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    grid.current?.querySelector<HTMLButtonElement>("[data-selected=true]")?.focus();
  }, [selected]);

  const pick = (d: Date, focus = false) => {
    focusNext.current = focus;
    setSelected(d);
    if (d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  };
  const shiftMonth = (n: number) => {
    const m = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setMonth(m);
    const sameMonthAsToday = m.getFullYear() === today.getFullYear() && m.getMonth() === today.getMonth();
    setSelected(sameMonthAsToday ? new Date(today.getFullYear(), today.getMonth(), today.getDate()) : m);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step !== undefined) {
      e.preventDefault();
      pick(addDays(selected, step), true);
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      pick(new Date(selected.getFullYear(), selected.getMonth() + (e.key === "PageUp" ? -1 : 1), Math.min(selected.getDate(), 28)), true);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const dow = (selected.getDay() + 6) % 7;
      pick(addDays(selected, e.key === "Home" ? -dow : 6 - dow), true);
    }
  };

  const chosen = byDay.get(dayKey(selected)) ?? [];
  const title = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const isThisMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();
  const monthCount = (data?.items ?? []).filter((e) => new Date(e.startsAt).getMonth() === month.getMonth()).length;

  return (
    <div className="space-y-5">
      <div className="surface rounded-[var(--radius-card)] p-3 sm:p-4">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate pl-1 text-title-3 font-semibold" aria-live="polite">
            {title}
            {data && <span className="ml-2 text-caption font-normal text-fg-3">{monthCount === 1 ? "1 event" : `${monthCount} events`}</span>}
          </h2>
          {!isThisMonth && <Button size="sm" variant="ghost" onClick={() => pick(new Date(today.getFullYear(), today.getMonth(), today.getDate()))}>Today</Button>}
          <IconButton label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft /></IconButton>
          <IconButton label="Next month" onClick={() => shiftMonth(1)}><ChevronRight /></IconButton>
        </div>
        <div className="grid grid-cols-7 pb-1 text-center text-micro font-semibold text-fg-3" aria-hidden>
          {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
        </div>
        <div ref={grid} role="group" aria-label={`${title}. Use the arrow keys to move between days.`} onKeyDown={onKey} className={cn("grid grid-cols-7 gap-1 transition-opacity", isLoading && "opacity-60")}>
          {days.map((d) => {
            const k = dayKey(d);
            const list = byDay.get(k) ?? [];
            const inMonth = d.getMonth() === month.getMonth();
            const isToday = k === dayKey(today);
            const isSel = k === dayKey(selected);
            const going = list.some((e) => e.viewer.registered);
            const label = `${d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}${list.length ? `, ${list.length === 1 ? "1 event" : `${list.length} events`}` : ", no events"}${going ? ", you're going" : ""}`;
            return (
              <button
                key={k}
                type="button"
                tabIndex={isSel ? 0 : -1}
                data-selected={isSel}
                aria-pressed={isSel}
                aria-label={label}
                onClick={() => pick(d)}
                className={cn(
                  "relative flex min-h-12 flex-col items-stretch rounded-[12px] p-1 text-left transition-colors sm:min-h-24 sm:p-1.5",
                  isSel ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent)]" : "hover:bg-surface-2",
                  !inMonth && "opacity-45",
                )}
              >
                <span className={cn("tabular mx-auto flex size-7 items-center justify-center rounded-full text-caption font-semibold sm:mx-0", isToday && "bg-accent text-white")}>{d.getDate()}</span>
                {/* Phones: one dot per event (up to 3). Larger screens: the first titles. */}
                {list.length > 0 && (
                  <span className="mt-auto flex justify-center gap-0.5 pb-0.5 sm:hidden" aria-hidden>
                    {list.slice(0, 3).map((e) => <span key={e.id} className={cn("size-1.5 rounded-full", e.viewer.registered ? "bg-success" : "bg-accent")} />)}
                  </span>
                )}
                <span className="mt-1 hidden min-w-0 space-y-0.5 sm:block" aria-hidden>
                  {list.slice(0, 2).map((e) => (
                    <span key={e.id} className={cn("flex min-w-0 items-center gap-1 truncate rounded-[6px] px-1.5 py-0.5 text-[11px] leading-4 font-semibold", e.status === "cancelled" ? "bg-surface-2 text-fg-3 line-through" : e.viewer.registered ? "bg-[color-mix(in_srgb,var(--success)_16%,transparent)] text-fg" : "bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-fg")}>
                      {e.online && <Video className="size-3 shrink-0" />}
                      <span className="truncate">{new Date(e.startsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} {e.title}</span>
                    </span>
                  ))}
                  {list.length > 2 && <span className="block px-1.5 text-[11px] text-fg-3">+{list.length - 2} more</span>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-micro text-fg-3">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-accent" /> Event</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-success" /> You&apos;re going</span>
        </p>
      </div>

      <section aria-label="Events on the chosen day">
        <h3 className="mb-3 text-callout font-semibold">{selected.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</h3>
        {error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : isLoading && !data ? (
          <Skeleton className="h-36 rounded-card" />
        ) : chosen.length ? (
          <div className="grid gap-3 md:grid-cols-2">{chosen.map((e) => <EventCard key={e.id} event={e} />)}</div>
        ) : (
          <Empty icon={<CalendarDays />} title="Nothing on this day" text={monthCount ? "Pick a day with events to see them here." : "No events this month match your filters."} />
        )}
      </section>
    </div>
  );
}
