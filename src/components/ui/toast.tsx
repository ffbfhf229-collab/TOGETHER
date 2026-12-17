"use client";

import { cn } from "@/lib/cn";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, AlertCircle, Info } from "lucide-react";
import { playSound } from "@/lib/sound";
import { errorMessage } from "@/lib/client";

type Toast = { id: number; kind: "success" | "error" | "info"; text: string };
type Api = { success: (t: string) => void; error: (t: unknown) => void; info: (t: string) => void };

const Ctx = createContext<Api | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    if (kind !== "info") playSound(kind);
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { id, kind, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === "error" ? 5200 : 3200);
  }, []);
  const api = useMemo<Api>(() => ({ success: (t) => push("success", t), error: (e) => push("error", errorMessage(e)), info: (t) => push("info", t) }), [push]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[var(--float)] z-[100] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.94, transition: { duration: 0.18 } }}
              transition={{ type: "spring", stiffness: 520, damping: 34 }}
              role={t.kind === "error" ? "alert" : "status"}
              className="glass-panel glass-strong pointer-events-auto flex max-w-md items-center gap-2.5 rounded-[22px] py-2 pr-4 pl-2 text-callout font-medium text-fg shadow-[var(--shadow-float)]"
            >
              <span className={cn("grid size-8 shrink-0 animate-pop place-items-center rounded-full", t.kind === "success" ? "bg-success-soft text-success" : t.kind === "error" ? "bg-danger-soft text-danger" : "bg-accent-soft text-accent")}>{t.kind === "success" ? <CheckCircle2 className="size-[18px]" /> : t.kind === "error" ? <AlertCircle className="size-[18px]" /> : <Info className="size-[18px]" />}</span>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast outside ToastProvider");
  return ctx;
}
