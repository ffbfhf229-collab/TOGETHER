"use client";
import { useState } from "react";
import { Coins, LayoutGrid, Plus, Target, Users, X } from "lucide-react";
import { QUEST_CATEGORIES, QUEST_METRICS, type QuestCategory, type QuestMetric } from "../../../../src/lib/shop";
import { api, ApiError, ago, date, int, qs, useApi } from "@/lib/client";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Modal, SkeletonRows, Stat, useToast, type Tone } from "@/components/ui";
import { coins } from "./coins";

type Status = "draft" | "active" | "retired";
type Cadence = "once" | "daily" | "weekly";
type Quest = {
  id: string; slug: string; category: QuestCategory; title: string; description: string; metric: QuestMetric; target: number; scope: "personal" | "shared"; cadence: Cadence;
  reward_coins: number; starts_at: string | null; ends_at: string | null; status: Status; sort_order: number; updated_at: string;
  claims: number; coins_paid: number; claims_week: number; members: number;
};

const CATEGORIES = Object.keys(QUEST_CATEGORIES) as QuestCategory[];
const METRICS = Object.keys(QUEST_METRICS) as QuestMetric[];
const STATUS_TONE: Record<Status, Tone> = { draft: "neutral", active: "good", retired: "warning" };
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", active: "Live", retired: "Retired" };
const CADENCE: Record<Cadence, string> = { once: "Once", daily: "Every day", weekly: "Every week" };

/** Mirrors the server: some categories fix how often a quest repeats and whether members share progress. */
const shape = (category: QuestCategory, cadence: Cadence) => ({
  scope: category === "community" ? "shared" : "personal",
  cadence: category === "daily" ? "daily" : category === "weekly" ? "weekly" : category === "special" ? "once" : cadence,
}) as { scope: "personal" | "shared"; cadence: Cadence };

const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function QuestsView() {
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [editing, setEditing] = useState<Quest | "new" | null>(null);
  const [change, setChange] = useState<{ quest: Quest; to: Status | "delete" } | null>(null);
  const toast = useToast();
  const { data, error, mutate } = useApi<{ items: Quest[]; stats: { active: number; claims_week: number; coins_week: number } }>(`/api/quests${qs({ status, category })}`);
  const verb = change?.to === "active" ? (change.quest.status === "draft" ? "Publish" : "Bring back") : change?.to === "retired" ? "Retire" : "Delete";
  return (
    <div className="stack" style={{ gap: 22 }} data-testid="quests">
      {data && (
        <div className="grid grid-4">
          <Stat label="Live quests" icon={<Target />} value={int(data.stats.active)} />
          <Stat label="Rewards claimed" icon={<Users />} value={int(data.stats.claims_week)} foot="Last 7 days" />
          <Stat label="Coins paid for quests" icon={<Coins />} value={int(data.stats.coins_week)} foot="Last 7 days" />
          <Stat label="Quest kinds" icon={<LayoutGrid />} value={int(new Set(data.items.filter((q) => q.status === "active").map((q) => q.category)).size)} foot="of 5 have a live quest" />
        </div>
      )}
      <Card pad={false} title="Quests" sub="Quests live in the Shop. Progress is counted from what members really do; rewards are paid once per period when they claim." actions={<button className="btn sm primary" onClick={() => setEditing("new")} data-testid="quest-new"><Plus size={14} /> New quest</button>}>
        <div className="collection-toolbar">
          <select className="select" aria-label="Kind" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All kinds</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{QUEST_CATEGORIES[c].label}</option>)}
          </select>
          <select className="select" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">Any status</option>
            {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<Target />} title="No quests match" text="Create a quest. It starts as a draft that members can't see." /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Quest</th><th>Kind</th><th>Goal</th><th className="tabular">Reward</th><th>Status</th><th className="tabular">Claimed</th><th /></tr></thead>
            <tbody>{data.items.map((q) => (
              <tr key={q.id} data-testid="quest-row">
                <td><button className="collection-name link" onClick={() => setEditing(q)}>{q.title}</button>{q.description && <div className="collection-meta">{q.description}</div>}</td>
                <td>{QUEST_CATEGORIES[q.category].label}<div className="collection-meta">{CADENCE[q.cadence]}{q.scope === "shared" ? " · together" : ""}</div></td>
                <td>{int(q.target)} × {QUEST_METRICS[q.metric]?.label.toLowerCase() ?? q.metric}</td>
                <td className="tabular">{int(q.reward_coins)}</td>
                <td><Badge tone={STATUS_TONE[q.status]}>{STATUS_LABEL[q.status]}</Badge>{q.ends_at && <div className="collection-meta">{new Date(q.ends_at) > new Date() ? `Ends ${date(q.ends_at)}` : `Ended ${date(q.ends_at)}`}</div>}</td>
                <td className="tabular">{int(q.claims)}<div className="collection-meta">{int(q.claims_week)} this week</div></td>
                <td>
                  <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                    {q.status === "draft" && <button className="btn sm" onClick={() => setChange({ quest: q, to: "active" })}>Publish</button>}
                    {q.status === "active" && <button className="btn sm ghost" onClick={() => setChange({ quest: q, to: "retired" })}>Retire</button>}
                    {q.status === "retired" && <button className="btn sm ghost" onClick={() => setChange({ quest: q, to: "active" })}>Bring back</button>}
                    {q.status === "draft" && q.claims === 0 && <button className="btn sm ghost icon" aria-label={`Delete ${q.title}`} title="Delete draft" onClick={() => setChange({ quest: q, to: "delete" })}><X size={14} /></button>}
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      {editing && <QuestEditor quest={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => mutate()} />}
      <ActionModal
        open={!!change}
        onClose={() => setChange(null)}
        title={`${verb}: ${change?.quest.title ?? ""}`}
        tone={change?.to === "delete" || change?.to === "retired" ? "danger" : "primary"}
        description={change?.to === "active" ? "Members see it in the Shop under Quests as soon as its time window allows." : change?.to === "retired" ? "It disappears from the Shop. Rewards already claimed stay with the members." : "The draft is removed for good."}
        confirmLabel={verb}
        onSubmit={async ({ reason }) => {
          const q = change!.quest;
          if (change!.to === "delete") await api(`/api/quests/${q.id}`, { method: "DELETE", body: { reason } });
          else await api(`/api/quests/${q.id}`, { method: "PATCH", body: { status: change!.to, expected: q.status, reason } });
          toast("good", change!.to === "delete" ? "Draft deleted" : "Status changed");
          await mutate();
        }}
        testId="quest-status"
      />
    </div>
  );
}

function QuestEditor({ quest, onClose, onSaved }: { quest: Quest | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState({
    category: quest?.category ?? ("daily" as QuestCategory), title: quest?.title ?? "", description: quest?.description ?? "", metric: quest?.metric ?? ("posts" as QuestMetric),
    target: String(quest?.target ?? 1), cadence: quest?.cadence ?? ("once" as Cadence), reward: String(quest?.reward_coins ?? 10),
    startsAt: toLocal(quest?.starts_at ?? null), endsAt: toLocal(quest?.ends_at ?? null), sortOrder: String(quest?.sort_order ?? 0), reason: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const claimed = (quest?.claims ?? 0) > 0;
  const s = shape(d.category, d.cadence);
  const cadenceFixed = d.category === "daily" || d.category === "weekly" || d.category === "special";

  const save = async () => {
    setBusy(true);
    setErrors({});
    setMessage("");
    const body = {
      category: d.category, title: d.title.trim(), description: d.description.trim(), metric: d.metric, target: Math.trunc(Number(d.target)), cadence: s.cadence,
      reward: Math.trunc(Number(d.reward)), startsAt: fromLocal(d.startsAt), endsAt: fromLocal(d.endsAt), sortOrder: Math.trunc(Number(d.sortOrder) || 0), reason: d.reason.trim(),
    };
    try {
      await api(quest ? `/api/quests/${quest.id}` : "/api/quests", { method: quest ? "PUT" : "POST", body });
      toast("good", quest ? "Quest saved" : "Draft created. Publish it when it's ready.");
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError) { setErrors(e.fields ?? {}); setMessage(e.message === "Invalid request." ? "Check the highlighted fields." : e.message); } else setMessage("Saving failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open wide onClose={onClose} title={quest ? `Edit ${quest.title}` : "New quest"} description={quest ? `${STATUS_LABEL[quest.status]} · claimed ${int(quest.claims)} times · updated ${ago(quest.updated_at)}` : "New quests are saved as drafts."} testId="quest-editor" footer={<>
      {message && <span className="form-error" role="alert" style={{ marginRight: "auto" }}>{message}</span>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || d.reason.trim().length < 3} onClick={save} data-testid="quest-save">{busy ? "Saving…" : quest ? "Save changes" : "Create draft"}</button>
    </>}>
      <div className="form-grid">
        <Field label="Kind" htmlFor="qu-cat" error={errors.category} hint={QUEST_CATEGORIES[d.category].hint}>
          <select id="qu-cat" className="select" value={d.category} disabled={claimed} onChange={(e) => set("category", e.target.value as QuestCategory)} data-testid="quest-category">{CATEGORIES.map((c) => <option key={c} value={c}>{QUEST_CATEGORIES[c].label}</option>)}</select>
        </Field>
        <Field label="Repeats" htmlFor="qu-cad" error={errors.cadence} hint={s.scope === "shared" ? "Everyone's progress counts toward one goal." : "Each member has their own progress."}>
          <select id="qu-cad" className="select" value={s.cadence} disabled={cadenceFixed || claimed} onChange={(e) => set("cadence", e.target.value as Cadence)}>{(Object.keys(CADENCE) as Cadence[]).map((c) => <option key={c} value={c}>{CADENCE[c]}</option>)}</select>
        </Field>
        <div className="span-2"><Field label="Title" htmlFor="qu-title" error={errors.title}><input id="qu-title" className="input" maxLength={80} value={d.title} onChange={(e) => set("title", e.target.value)} data-testid="quest-title" /></Field></div>
        <div className="span-2"><Field label="Description" htmlFor="qu-desc" error={errors.description} hint={`${d.description.length}/300`}><textarea id="qu-desc" className="textarea" rows={2} maxLength={300} value={d.description} onChange={(e) => set("description", e.target.value)} /></Field></div>
        <Field label="What counts" htmlFor="qu-metric" error={errors.metric} hint={claimed ? "Locked: members have already claimed this quest." : undefined}>
          <select id="qu-metric" className="select" value={d.metric} disabled={claimed} onChange={(e) => set("metric", e.target.value as QuestMetric)}>{METRICS.map((m) => <option key={m} value={m}>{QUEST_METRICS[m].label}</option>)}</select>
        </Field>
        <Field label="Goal" htmlFor="qu-target" error={errors.target} hint={d.metric === "profile_steps" ? "1 to 4" : undefined}><input id="qu-target" className="input tabular" type="number" min={1} max={d.metric === "profile_steps" ? 4 : 1000000} step={1} value={d.target} onChange={(e) => set("target", e.target.value)} data-testid="quest-target" /></Field>
        <Field label="Reward in Coins" htmlFor="qu-reward" error={errors.reward} hint={Number(d.reward) > 0 ? `${coins(Math.trunc(Number(d.reward)))} per claim` : undefined}><input id="qu-reward" className="input tabular" type="number" min={1} max={100000} step={1} value={d.reward} onChange={(e) => set("reward", e.target.value)} data-testid="quest-reward" /></Field>
        <Field label="Order" htmlFor="qu-order" error={errors.sortOrder}><input id="qu-order" className="input tabular" type="number" step={1} value={d.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} /></Field>
        <Field label="Starts" htmlFor="qu-from" error={errors.startsAt} hint="Empty: when published"><input id="qu-from" className="input" type="datetime-local" value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
        <Field label="Ends" htmlFor="qu-until" error={errors.endsAt} hint={d.category === "limited" ? "Required for limited-time quests" : "Empty: no end"}><input id="qu-until" className="input" type="datetime-local" value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} data-testid="quest-ends" /></Field>
        <div className="span-2"><Field label="Reason (saved in the audit log)" htmlFor="qu-reason" error={errors.reason}><input id="qu-reason" className="input" maxLength={1000} value={d.reason} onChange={(e) => set("reason", e.target.value)} data-testid="quest-reason" /></Field></div>
      </div>
    </Modal>
  );
}
