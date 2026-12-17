"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, CalendarDays, ChevronRight, Eraser, Hash, History, Link2, MessageSquarePlus, ShieldCheck, Sparkles, Square, Trash2, Trophy, X } from "lucide-react";
import { Button, ErrorState, Skeleton } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { useUser } from "@/components/providers";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import type { AssistantCard } from "@/lib/assistant-core";

type Info = { provider: "builtin" | "llm"; name: string; note: string };
type ConversationItem = { id: string; title: string; updatedAt: string };
type Msg = { id: string; role: "user" | "assistant"; body: string; cards: AssistantCard[]; failed?: boolean };
type Live = { body: string; cards: AssistantCard[] };

const SUGGESTIONS = [
  "Find communities that match my interests",
  "Football clubs near me",
  "Help me write a post looking for basketball players",
  "What's new in my clubs and communities?",
  "How is my community doing?",
  "How does blocking work?",
];

const CARD_ICON: Record<AssistantCard["kind"], React.ReactNode> = {
  club: <ShieldCheck />,
  community: <Hash />,
  event: <CalendarDays />,
  activity: <Trophy />,
  post: <Sparkles />,
  link: <Link2 />,
};

export function AssistantView() {
  const me = useUser();
  const toast = useToast();
  const reduce = useReducedMotion();
  const list = useSWR<{ assistant: Info; conversations: ConversationItem[] }>("/api/assistant");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loadingConv, setLoadingConv] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState<{ text: string; retry: string } | null>(null);
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const busy = live !== null;

  // Keep the newest message in view while answers stream in.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, live?.body.length, live?.cards.length, error]);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(180, el.scrollHeight + el.offsetHeight - el.clientHeight)}px`;
  }, [input]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const open = useCallback(async (id: string | null) => {
    abortRef.current?.abort();
    setLive(null);
    setError(null);
    setHistoryOpen(false);
    setActiveId(id);
    if (!id) {
      setMessages([]);
      area.current?.focus();
      return;
    }
    setLoadingConv(true);
    try {
      const r = await api<{ messages: Msg[] }>(`/api/assistant/conversations/${id}`);
      setMessages(r.messages);
    } catch (e) {
      toast.error(e);
      setActiveId(null);
      setMessages([]);
    } finally {
      setLoadingConv(false);
    }
  }, [toast]);

  const ask = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    setError(null);
    setInput("");
    const local: Msg = { id: `local-${Date.now()}`, role: "user", body: text, cards: [] };
    setMessages((m) => [...m, local]);
    setLive({ body: "", cards: [] });
    const ctl = new AbortController();
    abortRef.current = ctl;
    let body = "";
    let cards: AssistantCard[] = [];
    let convId = activeId;
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ conversationId: activeId ?? undefined, message: text }),
        signal: ctl.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        throw new ApiError(res.status, j?.error?.code ?? "error", j?.error?.message ?? "TOGETHER AI couldn't answer. Please try again.");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as { type: string; conversationId?: string; text?: string; cards?: AssistantCard[]; messageId?: string; message?: string };
          if (ev.type === "start" && ev.conversationId && !convId) {
            convId = ev.conversationId;
            setActiveId(convId);
            void list.mutate();
          } else if (ev.type === "delta" && ev.text) {
            body += ev.text;
            setLive({ body, cards });
          } else if (ev.type === "cards" && ev.cards) {
            cards = ev.cards;
            setLive({ body, cards });
          } else if (ev.type === "done") {
            finished = true;
            setMessages((m) => [...m, { id: ev.messageId ?? `a-${Date.now()}`, role: "assistant", body, cards }]);
          } else if (ev.type === "error") {
            throw new Error(ev.message ?? "Something went wrong while answering.");
          }
        }
      }
      if (!finished) throw new Error("The answer was cut off. Please try again.");
      void list.mutate();
    } catch (e) {
      if (ctl.signal.aborted) {
        if (body) setMessages((m) => [...m, { id: `stopped-${Date.now()}`, role: "assistant", body: body + " …", cards }]);
      } else {
        setError({ text: e instanceof Error ? e.message : "Something went wrong.", retry: text });
      }
    } finally {
      setLive(null);
      abortRef.current = null;
    }
  };

  const clearConv = async () => {
    if (!activeId || busy) return;
    try {
      await api(`/api/assistant/conversations/${activeId}/messages`, { method: "DELETE" });
      setMessages([]);
      setError(null);
      toast.success("Conversation cleared");
    } catch (e) {
      toast.error(e);
    }
  };
  const deleteConv = async (id: string) => {
    try {
      await api(`/api/assistant/conversations/${id}`, { method: "DELETE" });
      if (id === activeId) void open(null);
      void list.mutate();
    } catch (e) {
      toast.error(e);
    }
  };

  const info = list.data?.assistant;
  const conversations = list.data?.conversations ?? [];
  const empty = !messages.length && !live && !loadingConv;
  const firstName = (me.nickname ?? "").split(/\s+/)[0];

  const history = (
    <nav aria-label="Your conversations" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h2 className="text-callout font-semibold">History</h2>
        <Button size="sm" variant="soft" onClick={() => open(null)}><MessageSquarePlus /> New</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {list.error ? (
          <ErrorState error={list.error} retry={() => list.mutate()} />
        ) : !list.data ? (
          <div className="space-y-2 px-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : !conversations.length ? (
          <p className="px-3 py-2 text-caption text-fg-3">Your conversations appear here. Only you can see them.</p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((c) => (
              <li key={c.id} className="group relative">
                <button
                  type="button"
                  onClick={() => open(c.id)}
                  aria-current={c.id === activeId ? "true" : undefined}
                  className={cn(
                    "w-full rounded-xl px-3 py-2.5 pr-10 text-left transition-colors",
                    c.id === activeId ? "bg-surface-2 text-fg" : "text-fg-2 hover:bg-surface-2/60",
                  )}
                >
                  <span className="block truncate text-callout font-medium">{c.title}</span>
                  <span className="block text-micro text-fg-3">{timeAgo(c.updatedAt)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete “${c.title}”`}
                  onClick={() => deleteConv(c.id)}
                  className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-fg-3 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface hover:text-danger focus-visible:opacity-100 pointer-coarse:opacity-100"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </nav>
  );

  return (
    <div className="flex h-[var(--view)]">
      <aside className="hidden w-[280px] shrink-0 flex-col border-r border-line lg:flex">{history}</aside>

      <AnimatePresence>
        {historyOpen && (
          <motion.div className="fixed inset-0 z-50 flex lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : 0.16 }}>
            <button type="button" aria-label="Close history" className="absolute inset-0 bg-black/40" onClick={() => setHistoryOpen(false)} />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Conversation history"
              className="relative flex h-full w-[min(320px,85vw)] flex-col bg-surface"
              initial={{ x: reduce ? 0 : -24 }}
              animate={{ x: 0 }}
              exit={{ x: reduce ? 0 : -24 }}
              transition={{ duration: reduce ? 0 : 0.2, ease: "easeOut" }}
            >
              <button type="button" aria-label="Close" onClick={() => setHistoryOpen(false)} className="absolute top-3 right-3 flex size-8 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2"><X className="size-4" /></button>
              <div className="h-10" />
              {history}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-line px-3 py-2.5 sm:px-5">
          <Button size="icon-sm" variant="ghost" className="lg:hidden" aria-label="Show conversation history" onClick={() => setHistoryOpen(true)}><History /></Button>

          <div className="min-w-0 flex-1">
            <h1 className="text-callout font-semibold">TOGETHER AI</h1>
            <p className="truncate text-micro text-fg-3">{info ? (info.provider === "llm" ? `AI model: ${info.name}` : "Built-in guide · no external AI connected") : " "}</p>
          </div>
          {activeId && messages.length > 0 && (
            <Button size="sm" variant="ghost" onClick={clearConv} disabled={busy}><Eraser /> <span className="hidden sm:inline">Clear</span></Button>
          )}
          <Button size="sm" variant="ghost" className="lg:hidden" onClick={() => open(null)} disabled={busy && !activeId}><MessageSquarePlus /> <span className="hidden sm:inline">New</span></Button>
        </header>

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-6" aria-live="polite" aria-busy={busy}>
          <div className="mx-auto flex max-w-2xl flex-col gap-4">
            {loadingConv && <div className="space-y-3"><Skeleton className="ml-auto h-10 w-2/3 rounded-2xl" /><Skeleton className="h-24 w-4/5 rounded-2xl" /></div>}
            {empty && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="py-6 sm:py-14">
                <h2 className="text-title-1 font-bold tracking-tight text-balance">{firstName ? `Hi ${firstName}, what are you looking for?` : "What are you looking for?"}</h2>
                <p className="mt-3 max-w-lg text-body text-fg-2">I can find clubs, communities, events and teammates, help you write posts, and explain how TOGETHER works. I only read and suggest; I never act for you.</p>
                <div className="mt-7 border-t border-line">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" onClick={() => ask(s)} className="group flex w-full items-center justify-between gap-3 border-b border-line py-3 text-left text-callout font-medium transition-colors hover:text-accent">
                      {s}
                      <ChevronRight className="size-4 shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
                    </button>
                  ))}
                </div>
                {info && <p className="mt-5 max-w-lg text-micro text-fg-3">{info.note} Conversations are private to you; delete them any time.</p>}
              </motion.div>
            )}
            {messages.map((m) => <Bubble key={m.id} m={m} reduce={!!reduce} />)}
            {live && (live.body ? <Bubble m={{ id: "live", role: "assistant", body: live.body, cards: live.cards }} reduce={!!reduce} streaming /> : <Typing />)}
            {error && (
              <div role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-callout">
                <p className="font-medium">{error.text}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => { setMessages((m) => m.slice(0, -1)); void ask(error.retry); }}>Try again</Button>
                  <Button size="sm" variant="ghost" onClick={() => setError(null)}>Dismiss</Button>
                </div>
              </div>
            )}
          </div>
        </div>

        <form
          className="border-t border-line bg-surface px-3 py-3 pb-[max(env(safe-area-inset-bottom),12px)] sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
        >
          <div className="mx-auto flex max-w-2xl items-end gap-2">
            <label htmlFor="assistant-input" className="sr-only">Message TOGETHER AI</label>
            <textarea
              id="assistant-input"
              ref={area}
              rows={1}
              value={input}
              maxLength={2000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              placeholder="Ask about clubs, events, writing a post…"
              className="max-h-[180px] min-h-11 flex-1 resize-none rounded-[22px] bg-surface-2 px-4 py-2.5 text-body outline-none placeholder:text-fg-3 focus-visible:shadow-[inset_0_0_0_2px_var(--accent)]"
            />
            {busy ? (
              <Button type="button" size="icon" variant="secondary" aria-label="Stop answering" onClick={() => abortRef.current?.abort()}><Square className="fill-current" /></Button>
            ) : (
              <Button type="submit" variant="accent" size="icon" aria-label="Send" disabled={!input.trim()}><ArrowUp /></Button>
            )}
          </div>
          <p className="mx-auto mt-1.5 max-w-2xl text-center text-micro text-fg-3">TOGETHER AI can be wrong. It never shares other members&apos; private details.</p>
        </form>
      </section>
    </div>
  );
}

function Bubble({ m, reduce, streaming }: { m: Msg; reduce: boolean; streaming?: boolean }) {
  const mine = m.role === "user";
  return (
    <motion.div
      initial={reduce || streaming ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className={cn("flex flex-col gap-2", mine ? "items-end" : "items-start")}
    >
      <div
        className={cn(
          "max-w-[88%] rounded-[20px] px-4 py-2.5 text-body break-words whitespace-pre-wrap",
          mine ? "rounded-br-md bg-accent text-on-accent" : "rounded-bl-md bg-surface-2 text-fg",
        )}
      >
        {m.body}
        {streaming && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-fg-3 motion-reduce:animate-none" aria-hidden />}
      </div>
      {m.cards.length > 0 && (
        <ul className="grid w-full max-w-[88%] gap-2 sm:grid-cols-2">
          {m.cards.map((c, i) => (
            <motion.li key={c.href} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: reduce ? 0 : Math.min(i, 6) * 0.04 }}>
              <Link href={c.href} className="group flex items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 transition-[transform,background-color] hover:bg-surface-2 active:scale-[0.98]">
                <span className="flex size-9 shrink-0 items-center justify-center text-accent [&_svg]:size-[18px]">{CARD_ICON[c.kind]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-callout font-medium">{c.title}</span>
                  {c.subtitle && <span className="block truncate text-micro text-fg-3">{c.subtitle}</span>}
                </span>
                <ChevronRight className="size-4 shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}

function Typing() {
  return (
    <div className="flex items-center gap-1 self-start rounded-[20px] rounded-bl-md bg-surface-2 px-4 py-3.5" role="status" aria-label="TOGETHER AI is typing">
      {[0, 1, 2].map((i) => (
        <span key={i} className="typing-dot size-1.5 rounded-full bg-fg-3" style={{ animationDelay: `${i * 0.16}s` }} />
      ))}
    </div>
  );
}
