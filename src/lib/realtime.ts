"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (data: any) => void;

const handlers = new Map<string, Set<Handler>>();
const bound = new Set<string>();
let source: EventSource | null = null;
let users = 0;
let retry = 0;
let connectedOnce = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function bind(type: string) {
  if (!source || bound.has(type)) return;
  bound.add(type);
  source.addEventListener(type, (e) => {
    let data: unknown = {};
    try {
      data = JSON.parse((e as MessageEvent).data);
    } catch {
      /* ignore */
    }
    handlers.get(type)?.forEach((h) => h(data));
  });
}

function connect() {
  if (source || typeof window === "undefined") return;
  source = new EventSource("/api/realtime");
  bound.clear();
  source.addEventListener("ready", () => {
    retry = 0;
    // Only after a drop: the first connection has nothing to catch up on.
    if (connectedOnce) handlers.get("__reconnect")?.forEach((h) => h({}));
    connectedOnce = true;
  });
  for (const type of handlers.keys()) bind(type);
  source.onerror = () => {
    source?.close();
    source = null;
    if (users > 0 && !timer) {
      const wait = Math.min(30_000, 1000 * 2 ** retry++);
      timer = setTimeout(() => {
        timer = null;
        connect();
      }, wait);
    }
  };
}

/** Listens to the member's personal live stream (notifications, inbox, voice signalling). */
export function useRealtime(type: string, handler: Handler) {
  const ref = useRef(handler);
  useLayoutEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const h: Handler = (d) => ref.current(d);
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type)!.add(h);
    users++;
    connect();
    bind(type);
    return () => {
      handlers.get(type)?.delete(h);
      users--;
      if (users <= 0 && source) {
        source.close();
        source = null;
        users = 0;
      }
    };
  }, [type]);
}

/** A separate stream for one conversation or voice room. */
export function useTopicStream(query: string | null, events: Record<string, Handler>) {
  const ref = useRef(events);
  useLayoutEffect(() => {
    ref.current = events;
  });
  useEffect(() => {
    if (!query) return;
    let es: EventSource | null = null;
    let stop = false;
    let attempt = 0;
    let t: ReturnType<typeof setTimeout>;
    const open = () => {
      if (stop) return;
      es = new EventSource(`/api/realtime?${query}`);
      es.addEventListener("ready", () => {
        if (attempt > 0) ref.current.__reconnect?.({});
        attempt = 0;
      });
      for (const type of Object.keys(ref.current)) {
        es.addEventListener(type, (e) => {
          try {
            ref.current[type]?.(JSON.parse((e as MessageEvent).data));
          } catch {
            /* ignore */
          }
        });
      }
      es.onerror = () => {
        es?.close();
        if (!stop) t = setTimeout(open, Math.min(20_000, 1000 * 2 ** attempt++));
      };
    };
    open();
    return () => {
      stop = true;
      clearTimeout(t);
      es?.close();
    };
  }, [query]);
}
