"use client";
import { useState } from "react";
import { LoaderCircle, AlertTriangle, Archive, EyeOff, Megaphone, Plus, Send } from "lucide-react";
import { ApiError, api, ago, date, until, useApi } from "@/lib/client";
import type { Announcement } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Modal, SkeletonRows, useToast, type Tone } from "@/components/ui";
import { Toolbar } from "@/components/page-tools";

const LEVELS = ["info", "success", "warning", "critical"] as const;
const LEVEL_TONE: Record<string, Tone> = { info: "info", success: "good", warning: "warning", critical: "critical" };
const STATE: Record<string, [Tone, string]> = {
  live: ["good", "Live"],
  draft: ["warning", "Draft"],
  scheduled: ["info", "Scheduled"],
  expired: ["neutral", "Expired"],
  archived: ["neutral", "Archived"],
};
type Act = { a: Announcement; action: "publish" | "unpublish" | "archive" };

export function Announcements() {
  const { data, error, mutate } = useApi<{ items: Announcement[] }>("/api/announcements");
  const [creating, setCreating] = useState(false);
  const [act, setAct] = useState<Act | null>(null);
  const [show, setShow] = useState<"current" | "archived">("current");
  const toast = useToast();
  const items = data?.items.filter((a) => (show === "archived" ? a.state === "archived" : a.state !== "archived")) ?? [];

  const copy = act
    ? {
        publish: { title: "Publish announcement?", text: "Members see it in the app within seconds.", btn: "Publish" },
        unpublish: { title: "Unpublish announcement?", text: "It disappears from the app and goes back to draft.", btn: "Unpublish" },
        archive: { title: "Archive announcement?", text: "It leaves the app and the list. Archived announcements are kept, never deleted.", btn: "Archive" },
      }[act.action]
    : { title: "", text: "", btn: "" };

  return (
    <>
      <Toolbar onRefresh={() => mutate()}>
        <button className="btn primary sm" onClick={() => setCreating(true)} data-testid="new-announcement">
          <Plus size={14} /> New announcement
        </button>
        <div className="seg" role="group" aria-label="Show">
          <button aria-pressed={show === "current"} onClick={() => setShow("current")}>
            Current
          </button>
          <button aria-pressed={show === "archived"} onClick={() => setShow("archived")}>
            Archived
          </button>
        </div>
      </Toolbar>
      {error && !data ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data ? (
        <div className="card">
          <SkeletonRows rows={5} />
        </div>
      ) : (
        <Card title="In-app announcements" sub="Live announcements show as a banner in the TOGETHER app until they expire, are unpublished or archived." pad={false}>
          {items.length ? (
            <div className="table-wrap">
              <table className="table" data-testid="announcements-table">
                <thead>
                  <tr>
                    <th>Announcement</th>
                    <th>Style</th>
                    <th>State</th>
                    <th>Published</th>
                    <th>Expires</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((a) => {
                    const [tone, label] = STATE[a.state] ?? ["neutral", a.state];
                    return (
                      <tr key={a.id}>
                        <td style={{ maxWidth: 420 }}>
                          <b>{a.title}</b>
                          {a.body && (
                            <div className="muted" style={{ fontSize: 12.5, overflowWrap: "anywhere" }}>
                              {a.body.length > 160 ? `${a.body.slice(0, 160)}…` : a.body}
                            </div>
                          )}
                          {a.release_id && (
                            <div className="faint" style={{ fontSize: 12 }}>
                              Linked to a release
                            </div>
                          )}
                        </td>
                        <td>
                          <Badge tone={LEVEL_TONE[a.level] ?? "neutral"}>{a.level}</Badge>
                        </td>
                        <td>
                          <Badge tone={tone}>{label}</Badge>
                        </td>
                        <td className="muted" title={date(a.published_at, true)}>
                          {a.published_at ? ago(a.published_at) : "—"}
                        </td>
                        <td className="muted" title={date(a.expires_at, true)}>
                          {a.expires_at ? (a.state === "expired" ? date(a.expires_at) : until(a.expires_at)) : "Never"}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {a.state === "draft" && (
                            <button className="btn sm" onClick={() => setAct({ a, action: "publish" })} data-testid="announcement-publish">
                              <Send size={13} /> Publish
                            </button>
                          )}
                          {(a.state === "live" || a.state === "scheduled" || a.state === "expired") && (
                            <button className="btn ghost sm" onClick={() => setAct({ a, action: "unpublish" })} data-testid="announcement-unpublish">
                              <EyeOff size={13} /> Unpublish
                            </button>
                          )}{" "}
                          {a.state !== "archived" && (
                            <button className="btn ghost sm" onClick={() => setAct({ a, action: "archive" })} data-testid="announcement-archive">
                              <Archive size={13} /> Archive
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Megaphone />} title={show === "archived" ? "Nothing archived" : "No announcements"} text={show === "archived" ? undefined : "Announcements you create appear here. Publishing a release can also post one."} />
          )}
        </Card>
      )}

      <AnnouncementForm
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={async (msg) => {
          toast("good", msg);
          await mutate();
        }}
      />

      <ActionModal
        open={!!act}
        onClose={() => setAct(null)}
        title={copy.title}
        description={act ? `“${act.a.title}”. ${copy.text}` : undefined}
        confirmLabel={copy.btn}
        tone={act?.action === "publish" ? "primary" : "danger"}
        testId="modal-announcement"
        onSubmit={async ({ reason }) => {
          if (!act) return;
          await api(`/api/announcements/${act.a.id}`, { method: "POST", body: { action: act.action, reason } });
          toast("good", { publish: "Announcement published.", unpublish: "Announcement unpublished.", archive: "Announcement archived." }[act.action]);
          await mutate();
        }}
      />
    </>
  );
}

const EMPTY = { title: "", body: "", level: "info", expires: "", publish: false, reason: "" };

function AnnouncementForm({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (msg: string) => Promise<void> }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setForm(EMPTY);
      setErrors({});
      setMessage("");
    }
  }
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.publish && form.reason.trim().length < 3) {
      setErrors({ reason: "Give a reason (at least 3 characters) to publish." });
      return;
    }
    setBusy(true);
    setErrors({});
    setMessage("");
    try {
      await api("/api/announcements", {
        method: "POST",
        body: {
          title: form.title,
          body: form.body,
          level: form.level,
          expiresAt: form.expires ? new Date(form.expires).toISOString() : null,
          publish: form.publish,
          ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
        },
      });
      await onSaved(form.publish ? "Announcement published." : "Draft saved.");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        const f = { ...(err.fields ?? {}) };
        if (f.expiresAt) f.expires = f.expiresAt;
        setErrors(f);
        setMessage(err.message);
      } else setMessage("Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title="New announcement" description="Shown as a banner at the top of the TOGETHER app while it is live." wide testId="modal-new-announcement">
      <form className="stack" style={{ gap: 14 }} onSubmit={submit}>
        <Field label="Title" htmlFor="ann-title" error={errors.title}>
          <input id="ann-title" className="input" value={form.title} onChange={(e) => set("title", e.target.value)} required minLength={3} maxLength={120} data-testid="announcement-title" />
        </Field>
        <Field label="Text" htmlFor="ann-body" hint={`${form.body.length}/1000`} error={errors.body}>
          <textarea id="ann-body" className="textarea" value={form.body} onChange={(e) => set("body", e.target.value)} maxLength={1000} />
        </Field>
        <div className="grid grid-2" style={{ gap: 14 }}>
          <Field label="Style" htmlFor="ann-level" error={errors.level}>
            <select id="ann-level" className="select" value={form.level} onChange={(e) => set("level", e.target.value)}>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l[0].toUpperCase() + l.slice(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Expires (optional)" htmlFor="ann-exp" hint="Your local time · at most a year ahead" error={errors.expires}>
            <input id="ann-exp" className="input" type="datetime-local" value={form.expires} onChange={(e) => set("expires", e.target.value)} />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.publish} onChange={(e) => set("publish", e.target.checked)} data-testid="announcement-publish-now" />
          Publish now (otherwise saved as a draft)
        </label>
        {form.publish && (
          <Field label="Reason (saved in the audit log)" htmlFor="ann-reason" error={errors.reason}>
            <textarea id="ann-reason" className="textarea" value={form.reason} onChange={(e) => set("reason", e.target.value)} maxLength={1000} />
          </Field>
        )}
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
          <button type="submit" className="btn primary" disabled={busy} data-testid="save-announcement">
            {busy && <LoaderCircle size={16} className="icon-loading" />}
            {form.publish ? "Publish" : "Save draft"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
