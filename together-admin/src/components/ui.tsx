"use client";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { LoaderCircle, AlertTriangle, CheckCircle2, CircleSlash, Database, Inbox, RefreshCw, X, XCircle, Zap } from "lucide-react";
import { ApiError } from "@/lib/client";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";

// ------------------------------------------------------------------ layout
export function Card({ title, sub, actions, children, foot, pad = true, className = "", id }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; foot?: ReactNode; pad?: boolean; className?: string; id?: string }) {
  return (
    <section className={`workspace-section ${className}`} id={id} aria-label={typeof title === "string" ? title : undefined}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {actions && <div className="actions">{actions}</div>}
        </header>
      )}
      {pad ? <div className="card-body">{children}</div> : children}
      {foot && <footer className="card-foot">{foot}</footer>}
    </section>
  );
}

export function Stat({ label, icon, value, foot, spark, small, testId }: { label: string; icon?: ReactNode; value: ReactNode; foot?: ReactNode; spark?: ReactNode; small?: boolean; testId?: string }) {
  return (
    <div className="card stat" data-testid={testId}>
      <div className="stat-label">
        {icon && <span className="stat-icon">{icon}</span>}
        {label}
      </div>
      <div className={`stat-value${small ? " small" : ""}`}>{value ?? <span className="stat-na">Not available</span>}</div>
      {foot && <div className="stat-foot">{foot}</div>}
      {spark && <div className="stat-spark" aria-hidden>{spark}</div>}
    </div>
  );
}

export const NA = ({ why }: { why?: string }) => (
  <span className="stat-na" title={why}>
    Not available
  </span>
);

// ------------------------------------------------------------------ badges
export type Tone = "good" | "warning" | "serious" | "critical" | "info" | "neutral";
export function Badge({ tone = "neutral", children, icon, title }: { tone?: Tone; children: ReactNode; icon?: ReactNode; title?: string }) {
  return (
    <span className={`badge ${tone === "neutral" ? "" : tone}`} title={title}>
      {icon}
      {children}
    </span>
  );
}

const USER_STATUS: Record<string, Tone> = { active: "good", suspended: "warning", banned: "critical", deleted: "neutral" };
export const UserStatus = ({ status }: { status: string }) => (
  <Badge tone={USER_STATUS[status] ?? "neutral"} icon={status === "banned" ? <CircleSlash /> : status === "suspended" ? <AlertTriangle /> : undefined}>
    {status}
  </Badge>
);

const PAY: Record<string, [Tone, string]> = {
  succeeded: ["good", "Succeeded"],
  pending: ["warning", "Pending"],
  failed: ["critical", "Failed"],
  refunded: ["serious", "Refunded"],
  partially_refunded: ["serious", "Partly refunded"],
};
export const PaymentStatus = ({ status }: { status: string }) => {
  const [tone, label] = PAY[status] ?? ["neutral", status];
  return <Badge tone={tone}>{label}</Badge>;
};

const SUB: Record<string, Tone> = { active: "good", trialing: "info", past_due: "critical", unpaid: "critical", incomplete: "warning", incomplete_expired: "neutral", canceled: "neutral", paused: "warning" };
export const SubStatus = ({ status, canceling }: { status: string; canceling?: boolean }) => (
  <Badge tone={canceling ? "warning" : (SUB[status] ?? "neutral")}>{canceling ? "cancels at period end" : status.replace(/_/g, " ")}</Badge>
);

export function HealthIcon({ status }: { status: string }) {
  if (status === "ok") return <CheckCircle2 size={16} className="status-ok" aria-label="OK" />;
  if (status === "degraded") return <AlertTriangle size={16} className="status-warn" aria-label="Degraded" />;
  if (status === "not_configured") return <CircleSlash size={16} className="status-off" aria-label="Not configured" />;
  return <XCircle size={16} className="status-bad" aria-label="Error" />;
}

export function SourceNote({ source, error }: { source: "stripe" | "webhook_records" | string; error?: string | null }) {
  return (
    <span className="source-note" data-testid="data-source">
      {source === "stripe" ? <Zap size={13} /> : <Database size={13} />}
      {source === "stripe" ? "Live from the Stripe API" : "From the app's payment records (written only by verified Stripe webhooks)"}
      {error ? ` · Stripe: ${error}` : ""}
    </span>
  );
}

// ------------------------------------------------------------------ states
export const Skeleton = ({ h = 16, w = "100%", r }: { h?: number; w?: number | string; r?: number }) => <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden />;

export function SkeletonStats({ n = 4 }: { n?: number }) {
  return (
    <div className="grid grid-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <div className="card stat" key={i}>
          <Skeleton h={14} w="45%" />
          <Skeleton h={28} w="60%" />
          <Skeleton h={12} w="35%" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="stack" style={{ gap: 12, padding: "16px 20px" }} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} h={18} w={`${90 - ((i * 13) % 35)}%`} />
      ))}
    </div>
  );
}

export function Empty({ title, text, icon }: { title: string; text?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty" role="status">
      {icon ?? <Inbox size={28} />}
      <b>{title}</b>
      {text && <p>{text}</p>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof ApiError ? error.message : "Something went wrong while loading this.";
  return (
    <div className="error-state" role="alert">
      <XCircle size={28} />
      <b>Could not load</b>
      <p>{msg}</p>
      {retry && (
        <button className="btn sm" onClick={retry}>
          <RefreshCw size={14} /> Try again
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ form bits
export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <span className="error">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; testId?: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange(!checked)} data-testid={testId} />;
}

export type RangeValue = { range: "today" | "7d" | "30d" | "90d" | "custom"; from?: string; to?: string };
const RANGE_KEY = "tga.range";

const RANGE_EVENT = "tga:range-changed";
let rangeMemory = '{"range":"30d"}';
function readRange() {
  try { return sessionStorage.getItem(RANGE_KEY) ?? rangeMemory; } catch { return rangeMemory; }
}
function subscribeRange(notify: () => void) {
  window.addEventListener(RANGE_EVENT, notify);
  return () => window.removeEventListener(RANGE_EVENT, notify);
}
export function useRange(): [RangeValue, (v: RangeValue) => void] {
  const stored = useSyncExternalStore(subscribeRange, readRange, () => '{"range":"30d"}');
  const value = useMemo<RangeValue>(() => {
    try {
      const parsed = JSON.parse(stored);
      if (["today", "7d", "30d", "90d", "custom"].includes(parsed?.range)) return parsed;
    } catch { /* Ignore invalid stored preferences. */ }
    return { range: "30d" };
  }, [stored]);
  const set = useCallback((next: RangeValue) => {
    rangeMemory = JSON.stringify(next);
    try { sessionStorage.setItem(RANGE_KEY, rangeMemory); } catch { /* Memory still works. */ }
    window.dispatchEvent(new Event(RANGE_EVENT));
  }, []);
  return [value, set];
}

export function RangePicker({ value, onChange }: { value: RangeValue; onChange: (v: RangeValue) => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(value.from ?? "");
  const [to, setTo] = useState(value.to ?? today);
  const opts: [RangeValue["range"], string][] = [
    ["today", "Today"],
    ["7d", "7 days"],
    ["30d", "30 days"],
    ["90d", "90 days"],
    ["custom", "Custom"],
  ];
  return (
    <div className="row wrap" data-testid="range-picker">
      <div className="seg" role="group" aria-label="Date range">
        {opts.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={value.range === k} onClick={() => (k === "custom" ? onChange({ range: "custom", from: from || today, to: to || today }) : onChange({ range: k }))}>
            {l}
          </button>
        ))}
      </div>
      {value.range === "custom" && (
        <div className="row">
          <input className="input sm" type="date" aria-label="From" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
          <span className="faint">–</span>
          <input className="input sm" type="date" aria-label="To" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
          <button className="btn sm" type="button" disabled={!from || !to || from > to} onClick={() => onChange({ range: "custom", from, to })}>
            Apply
          </button>
        </div>
      )}
    </div>
  );
}

export const rangeParams = (r: RangeValue) => (r.range === "custom" ? { range: "custom", from: r.from, to: r.to } : { range: r.range });

// ------------------------------------------------------------------ modal
const subscribeMount = () => () => {};
export function Modal({ open, onClose, title, description, children, footer, wide, testId }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children?: ReactNode; footer?: ReactNode; wide?: boolean; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const mounted = useSyncExternalStore(subscribeMount, () => true, () => false);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open || !mounted) return;
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first = ref.current?.querySelector<HTMLElement>("input, textarea, select, button:not(.modal-x)");
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab" && ref.current) {
        const els = [...ref.current.querySelectorAll<HTMLElement>("button, input:not([type=hidden]), textarea, select, a[href]")].filter((x) => !x.hasAttribute("disabled") && x.getClientRects().length > 0);
        if (!els.length) return;
        const [a, b] = [els[0], els[els.length - 1]];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open, mounted]);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>{open && <motion.div key="dialog" className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .18 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div initial={{ opacity: 0, y: 18, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: .98 }} transition={{ type: "spring", stiffness: 400, damping: 34 }} className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? `${titleId}-description` : undefined} tabIndex={-1} ref={ref} data-testid={testId}>
        <div className="modal-head">
          <div style={{ flex: 1 }}>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={`${titleId}-description`}>{description}</p>}
          </div>
          <button className="btn ghost sm icon modal-x" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </motion.div>
    </motion.div>}</AnimatePresence>, document.body,
  );
}

/**
 * A confirmation that needs a written reason (and optional extra fields). The
 * server validates everything again; field errors it returns are shown here.
 */
export function ActionModal<T extends Record<string, unknown>>({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  tone = "primary",
  reasonLabel = "Reason (saved in the audit log)",
  reasonRequired = true,
  extra,
  onSubmit,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  reasonLabel?: string;
  reasonRequired?: boolean;
  extra?: (fields: Record<string, string>, set: (k: string, v: string) => void, errors: Record<string, string>) => ReactNode;
  onSubmit: (data: { reason: string; fields: Record<string, string> }) => Promise<T | void>;
  testId?: string;
}) {
  const [reason, setReason] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const id = useId();
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setReason("");
      setFields({});
      setErrors({});
      setMessage("");
    }
  }
  const set = (k: string, v: string) => setFields((f) => ({ ...f, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reasonRequired && reason.trim().length < 3) {
      setErrors({ reason: "Give a reason (at least 3 characters)." });
      return;
    }
    setBusy(true);
    setErrors({});
    setMessage("");
    try {
      await onSubmit({ reason: reason.trim(), fields });
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {});
        setMessage(err.message);
      } else setMessage("Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={title} description={description} testId={testId}>
      <form onSubmit={submit} className="stack" style={{ gap: 14 }}>
        {extra?.(fields, set, errors)}
        <Field label={reasonLabel} htmlFor={`${id}-reason`} error={errors.reason}>
          <textarea id={`${id}-reason`} className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} required={reasonRequired} aria-invalid={!!errors.reason} name="reason" />
        </Field>
        {message && (
          <div className="login-msg" role="alert">
            <AlertTriangle size={15} />
            {message}
          </div>
        )}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={`btn ${tone}`} disabled={busy} data-testid="confirm-action">
            {busy && <LoaderCircle size={16} className="icon-loading" />}
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ toasts
type Toast = { id: number; tone: "good" | "critical" | "info"; text: string };
const ToastCtx = createContext<(tone: Toast["tone"], text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-3), { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "critical" ? 8000 : 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        <AnimatePresence>{items.map((t) => (
          <motion.div key={t.id} layout initial={{ opacity: 0, y: 16, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 16 }} className={`toast ${t.tone}`}>
            {t.tone === "critical" ? <XCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{t.text}</span>
            <button className="btn ghost sm icon x" aria-label="Dismiss" onClick={() => setItems((x) => x.filter((y) => y.id !== t.id))}>
              <X size={14} />
            </button>
          </motion.div>
        ))}</AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

// ------------------------------------------------------------------ table pager
export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span className="tabular">
        {total === 0 ? "No results" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}
      </span>
      <div className="row">
        <button className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button className="btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
