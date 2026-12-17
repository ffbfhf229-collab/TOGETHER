"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, IconButton } from "./core";

function useLockScroll(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
}

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside an open dialog and gives focus back to where it was on close. */
function useFocusTrap(open: boolean, panel: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => {
      const p = panel.current;
      if (!p || p.contains(document.activeElement)) return;
      (p.querySelector<HTMLElement>("[autofocus]") ?? p.querySelector<HTMLElement>("input, textarea, select") ?? p.querySelector<HTMLElement>(FOCUSABLE) ?? p).focus();
    }, 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [open, panel]);
}

const noopSubscribe = () => () => {};

export function Portal({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return mounted ? createPortal(children, document.body) : null;
}

/** Bottom sheet on phones, centred dialog on larger screens. */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  useLockScroll(open);
  useEscape(open, onClose);
  const panel = useRef<HTMLDivElement>(null);
  useFocusTrap(open, panel);
  const titleId = useId();
  const widths = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" };
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
            <motion.div
              className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[6px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={onClose}
            />
            <motion.div
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-labelledby={title !== undefined ? titleId : undefined}
              tabIndex={-1}
              initial={{ y: 40, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 24, opacity: 0, scale: 0.985, transition: { duration: 0.16 } }}
              transition={{ type: "spring", damping: 34, stiffness: 380, mass: 0.85 }}
              className={cn(
                "glass-panel glass-strong relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[var(--radius-sheet)] outline-none sm:rounded-[var(--radius-panel)]",
                widths[size],
                className,
              )}
            >
              <div aria-hidden className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" />
              {title !== undefined && (
                <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-3 pb-2 sm:px-6 sm:pt-5">
                  <div className="min-w-0 pt-1.5">
                    <h2 id={titleId} className="text-title-2">{title}</h2>
                    {description && <p className="mt-1 text-callout text-fg-2">{description}</p>}
                  </div>
                  <IconButton label="Close" onClick={onClose} className="-mr-2" tooltip={false}><X /></IconButton>
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 scrollbar-thin sm:px-6">{children}</div>
              {footer && <div className="shrink-0 border-t border-line px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">{footer}</div>}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

export function Confirm({
  open,
  onClose,
  onConfirm,
  title,
  text,
  confirmLabel = "Confirm",
  danger,
  loading,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  text?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      {text && <p className="text-body leading-relaxed text-fg-2">{text}</p>}
      {children}
      <div className="mt-6 flex gap-2.5">
        <Button variant="secondary" block onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "danger" : "primary"} block onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

export type MenuItem = { label: ReactNode; icon?: ReactNode; onSelect: () => void; danger?: boolean; hidden?: boolean; hint?: ReactNode };

/**
 * Glass dropdown menu. Opens with click, Enter, Space or ArrowDown; arrow
 * keys, Home and End move through the items; Escape closes and returns focus
 * to the trigger.
 */
export function Menu({ trigger, items, align = "end", side = "bottom", className, label, header, footer }: { trigger: (props: { onClick: () => void; onKeyDown: (e: ReactKeyboardEvent) => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) => ReactNode; items: MenuItem[]; align?: "start" | "end"; side?: "top" | "bottom"; className?: string; label?: string; header?: ReactNode; footer?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Which item gets focus when the menu was opened from the keyboard.
  const [focusTarget, setFocusTarget] = useState<"first" | "last" | null>(null);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) ref.current?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    let frame = 0;
    if (focusTarget) {
      frame = requestAnimationFrame(() => {
        const els = list.current?.querySelectorAll<HTMLElement>("[role=menuitem]");
        if (els?.length) (focusTarget === "last" ? els[els.length - 1] : els[0]).focus();
        setFocusTarget(null);
      });
    }
    return () => {
      document.removeEventListener("mousedown", onDown);
      cancelAnimationFrame(frame);
    };
  }, [open, focusTarget]);

  const onTriggerKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFocusTarget(e.key === "ArrowUp" ? "last" : "first");
      setOpen(true);
    } else if ((e.key === "Enter" || e.key === " ") && !open) {
      setFocusTarget("first");
    }
  };
  const onListKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const els = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const n = e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length;
      els[n]?.focus();
    }
  };

  const visible = items.filter((i) => !i.hidden);
  return (
    <div ref={ref} className={cn("relative", className)}>
      {trigger({ onClick: () => setOpen((o) => !o), onKeyDown: onTriggerKey, "aria-expanded": open, "aria-haspopup": "menu" })}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: side === "top" ? 4 : -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ type: "spring", stiffness: 650, damping: 40 }}
            style={{ transformOrigin: `${side === "top" ? "bottom" : "top"} ${align === "end" ? "right" : "left"}` }}
            className={cn("glass-panel glass-strong absolute z-50 min-w-56 rounded-[18px] p-1.5 text-fg", side === "top" ? "bottom-full mb-2" : "mt-2", align === "end" ? "right-0" : "left-0")}
          >
            {header}
            <div ref={list} role="menu" aria-label={label} onKeyDown={onListKey}>
            {visible.map((item, i) => (
              <button
                key={i}
                role="menuitem"
                type="button"
                tabIndex={-1}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className={cn(
                  "flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-callout font-medium outline-none transition-colors duration-100 hover:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)] pointer-coarse:h-11 [&_svg]:size-[17px] [&_svg]:shrink-0",
                  item.danger ? "text-danger" : "text-fg [&_svg]:text-fg-2",
                )}
              >
                {item.icon}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint && <span className="text-micro text-fg-3">{item.hint}</span>}
              </button>
            ))}
            </div>
            {footer}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
