"use client";
import { useState } from "react";
import { LoaderCircle, AlertTriangle, ChevronDown, ChevronRight, Package, Pencil, Plus, Send } from "lucide-react";
import { ApiError, api, ago, date, int, useApi } from "@/lib/client";
import type { Release } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Modal, SkeletonRows, useToast } from "@/components/ui";
import { Toolbar } from "@/components/page-tools";

const LEVELS = ["info", "success", "warning", "critical"] as const;

export const KindBadge = ({ kind }: { kind: string }) =>
  kind === "source" ? (
    <Badge tone="info" title="Needs a code deploy to reach members">
      Code
    </Badge>
  ) : (
    <Badge title="Takes effect without a deploy">Content</Badge>
  );

export function ReleaseList() {
  const { data, error, mutate } = useApi<{ items: Release[] }>("/api/releases");
  const [editing, setEditing] = useState<Release | "new" | null>(null);
  const [publishing, setPublishing] = useState<Release | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toast = useToast();

  return (
    <>
      <Toolbar onRefresh={() => mutate()}>
        <button className="btn primary sm" onClick={() => setEditing("new")} data-testid="new-release">
          <Plus size={14} /> New release
        </button>
      </Toolbar>
      {error && !data ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data ? (
        <div className="card">
          <SkeletonRows rows={6} />
        </div>
      ) : (
        <Card title="Release history" sub="A release is a versioned set of notes. Publishing it can post an in-app announcement. Code releases also need a deploy (Deploys tab)." pad={false}>
          {data.items.length ? (
            <div className="table-wrap">
              <table className="table" data-testid="releases-table">
                <thead>
                  <tr>
                    <th style={{ width: 28 }} aria-label="Expand" />
                    <th>Version</th>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Published</th>
                    <th className="num">Deploys</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.flatMap((r) => {
                    const expanded = !!open[r.id];
                    const rows = [
                      <tr key={r.id} data-testid={`release-${r.version}`}>
                        <td>
                          <button className="btn ghost sm" aria-expanded={expanded} aria-label={expanded ? "Hide notes" : "Show notes"} onClick={() => setOpen((o) => ({ ...o, [r.id]: !expanded }))} style={{ padding: 4 }}>
                            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td className="mono">{r.version}</td>
                        <td>{r.title}</td>
                        <td>
                          <KindBadge kind={r.kind} />
                        </td>
                        <td>{r.status === "published" ? <Badge tone="good">Published</Badge> : <Badge tone="warning">Draft</Badge>}</td>
                        <td className="muted" title={date(r.published_at, true)}>
                          {r.published_at ? ago(r.published_at) : "—"}
                        </td>
                        <td className="num">{int(r.deploys)}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {r.status === "draft" && (
                            <>
                              <button className="btn ghost sm" onClick={() => setEditing(r)} data-testid="edit-release">
                                <Pencil size={13} /> Edit
                              </button>{" "}
                              <button className="btn sm" onClick={() => setPublishing(r)} data-testid="publish-release">
                                <Send size={13} /> Publish
                              </button>
                            </>
                          )}
                        </td>
                      </tr>,
                    ];
                    if (expanded)
                      rows.push(
                        <tr key={`${r.id}-notes`}>
                          <td />
                          <td colSpan={7}>
                            {r.description && <p style={{ margin: "0 0 8px", whiteSpace: "pre-wrap" }}>{r.description}</p>}
                            {r.notes.length ? (
                              <ul style={{ margin: 0, paddingLeft: 18 }}>
                                {r.notes.map((n, i) => (
                                  <li key={i}>{n}</li>
                                ))}
                              </ul>
                            ) : (
                              <span className="faint">No notes.</span>
                            )}
                            <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>
                              Created {date(r.created_at, true)} · updated {ago(r.updated_at)}
                            </div>
                          </td>
                        </tr>,
                      );
                    return rows;
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Package />} title="No releases yet" text="Create a release to keep a versioned history of what changed and tell members about it." />
          )}
        </Card>
      )}

      <ReleaseForm
        release={editing}
        onClose={() => setEditing(null)}
        onSaved={async (verb) => {
          toast("good", verb);
          await mutate();
        }}
      />

      <ActionModal
        open={!!publishing}
        onClose={() => setPublishing(null)}
        title={`Publish ${publishing?.version ?? ""}?`}
        description={
          publishing?.kind === "source"
            ? "This marks the release as published and can announce it in the app. It does not deploy code: start a deploy from the Deploys tab and wait for Render to report it live before announcing."
            : "This marks the release as published. With the announcement on, members see it in the app within seconds."
        }
        confirmLabel="Publish release"
        testId="modal-publish-release"
        extra={(f, set, errors) => (
          <>
            <label className="check">
              <input type="checkbox" checked={f.announce !== "no"} onChange={(e) => set("announce", e.target.checked ? "yes" : "no")} data-testid="publish-announce" />
              Post an in-app announcement
            </label>
            {f.announce !== "no" && (
              <Field label="Announcement style" htmlFor="pub-level">
                <select id="pub-level" className="select" value={f.level ?? "info"} onChange={(e) => set("level", e.target.value)}>
                  {LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {l[0].toUpperCase() + l.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={`Type ${publishing?.version ?? ""} to confirm`} htmlFor="pub-confirm" error={errors.confirm}>
              <input id="pub-confirm" className="input mono" autoComplete="off" value={f.confirm ?? ""} onChange={(e) => set("confirm", e.target.value)} data-testid="publish-confirm" />
            </Field>
          </>
        )}
        onSubmit={async ({ reason, fields }) => {
          if (!publishing) return;
          const res = await api<{ announcementId: string | null }>(`/api/releases/${publishing.id}/publish`, {
            method: "POST",
            body: { confirm: fields.confirm ?? "", announce: fields.announce !== "no", level: fields.level ?? "info", reason },
          });
          toast("good", `${publishing.version} published${res.announcementId ? " and announced" : ""}.`);
          await mutate();
        }}
      />
    </>
  );
}

function ReleaseForm({ release, onClose, onSaved }: { release: Release | "new" | null; onClose: () => void; onSaved: (msg: string) => Promise<void> }) {
  const isNew = release === "new";
  const [form, setForm] = useState({ version: "", title: "", description: "", notes: "", kind: "content" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Release | "new" | null>(null);
  if (shown !== release) {
    setShown(release);
    setErrors({});
    setMessage("");
    if (release && release !== "new") setForm({ version: release.version, title: release.title, description: release.description, notes: release.notes.join("\n"), kind: release.kind });
    else setForm({ version: "", title: "", description: "", notes: "", kind: "content" });
  }
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const notes = form.notes
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!release) return;
    setBusy(true);
    setErrors({});
    setMessage("");
    try {
      if (isNew) {
        await api("/api/releases", { method: "POST", body: { version: form.version.trim(), title: form.title, description: form.description, notes, kind: form.kind } });
        await onSaved(`Draft ${form.version.trim()} created.`);
      } else {
        await api(`/api/releases/${release.id}`, { method: "PATCH", body: { title: form.title, description: form.description, notes } });
        await onSaved(`Draft ${release.version} saved.`);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        const f = { ...(err.fields ?? {}) };
        for (const k of Object.keys(f)) if (k.startsWith("notes.")) f.notes = f[k];
        setErrors(f);
        setMessage(err.message);
      } else setMessage("Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!release} onClose={() => !busy && onClose()} title={isNew ? "New release" : `Edit draft ${release?.version ?? ""}`} description="Saved as a draft. Nothing reaches members until you publish it." wide testId="modal-release">
      <form className="stack" style={{ gap: 14 }} onSubmit={submit}>
        <div className="grid grid-2" style={{ gap: 14 }}>
          <Field label="Version" htmlFor="rel-version" hint="Semantic version, e.g. 1.4.0" error={errors.version}>
            <input id="rel-version" className="input mono" value={form.version} onChange={set("version")} disabled={!isNew} required placeholder="1.4.0" autoComplete="off" data-testid="release-version" />
          </Field>
          <Field label="Type" htmlFor="rel-kind" hint={form.kind === "source" ? "Code change: needs a deploy" : "Notes or settings only: no deploy"} error={errors.kind}>
            <select id="rel-kind" className="select" value={form.kind} onChange={set("kind")} disabled={!isNew}>
              <option value="content">Content</option>
              <option value="source">Code</option>
            </select>
          </Field>
        </div>
        <Field label="Title" htmlFor="rel-title" error={errors.title}>
          <input id="rel-title" className="input" value={form.title} onChange={set("title")} required minLength={3} maxLength={120} data-testid="release-title" />
        </Field>
        <Field label="Description" htmlFor="rel-desc" hint={`${form.description.length}/2000 · used as the announcement text`} error={errors.description}>
          <textarea id="rel-desc" className="textarea" value={form.description} onChange={set("description")} maxLength={2000} />
        </Field>
        <Field label="Release notes" htmlFor="rel-notes" hint={`One per line · ${notes.length}/40`} error={errors.notes}>
          <textarea id="rel-notes" className="textarea" value={form.notes} onChange={set("notes")} rows={5} placeholder={"Faster chat loading\nNew club settings"} />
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
          <button type="submit" className="btn primary" disabled={busy} data-testid="save-release">
            {busy && <LoaderCircle size={16} className="icon-loading" />}
            {isNew ? "Create draft" : "Save draft"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
