"use client";
import { useState } from "react";
import { Eye, Megaphone, MousePointerClick, Percent, Plus, X } from "lucide-react";
import { api, ApiError, ago, date, int, pct, qs, useApi } from "@/lib/client";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Modal, SkeletonRows, Stat, Switch, useToast, type Tone } from "@/components/ui";

type Placement = "feed" | "videos" | "friends" | "search";
type Status = "draft" | "active" | "paused" | "ended";
type PlacementRow = { key: Placement; label: string; enabled: boolean; spacing: number; updated_at: string };
type Campaign = {
  id: string; name: string; advertiser: string; headline: string; body: string; image_url: string | null; target_url: string; cta: string; placements: Placement[];
  starts_at: string; ends_at: string | null; status: Status; is_test: boolean; adults_only: boolean; daily_cap: number; priority: number; created_at: string; updated_at: string;
  running: boolean; impressions: number; clicks: number;
};
type Data = { placements: PlacementRow[]; campaigns: Campaign[]; totals: { impressions: number; clicks: number }; days: number };

const PLACEMENT_LABEL: Record<Placement, string> = { feed: "Home feed", videos: "Video browsing", friends: "Find Friends", search: "Search results" };
const STATUS_TONE: Record<Status, Tone> = { draft: "neutral", active: "good", paused: "warning", ended: "neutral" };
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", active: "Active", paused: "Paused", ended: "Ended" };

const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
const ctr = (clicks: number, impressions: number) => (impressions ? pct((clicks / impressions) * 100) : "—");

export function AdsView() {
  const [days, setDays] = useState(30);
  const [editing, setEditing] = useState<Campaign | "new" | null>(null);
  const [change, setChange] = useState<{ campaign: Campaign; to: Status | "delete" } | null>(null);
  const [place, setPlace] = useState<{ row: PlacementRow; enabled: boolean } | null>(null);
  const toast = useToast();
  const { data, error, mutate } = useApi<Data>(`/api/ads${qs({ days })}`);
  const verb = change?.to === "active" ? "Start" : change?.to === "paused" ? "Pause" : change?.to === "ended" ? "End" : "Delete";
  const anyOn = data?.placements.some((p) => p.enabled);
  const running = data?.campaigns.filter((c) => c.running).length ?? 0;
  return (
    <div className="stack" style={{ gap: 22 }} data-testid="ads">
      {data && (
        <div className="grid grid-4">
          <Stat label="Running campaigns" icon={<Megaphone />} value={int(running)} foot={anyOn ? "Shown to FREE members only" : "All placements are off"} />
          <Stat label="Impressions" icon={<Eye />} value={int(data.totals.impressions)} foot={`Last ${data.days} days`} />
          <Stat label="Clicks" icon={<MousePointerClick />} value={int(data.totals.clicks)} foot="Once per member, campaign and day" />
          <Stat label="Click rate" icon={<Percent />} value={ctr(data.totals.clicks, data.totals.impressions)} foot="Clicks ÷ impressions" />
        </div>
      )}
      <Card
        title="Placements"
        sub="Ads appear only in these browsing areas, never in chats, sign-in, security or account screens. PREMIUM members never see ads. A placement shows nothing until a campaign is running."
      >
        {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Placement</th><th className="tabular">One ad after every</th><th>Changed</th><th>On</th></tr></thead>
            <tbody>{data.placements.map((p) => (
              <tr key={p.key} data-testid="ad-placement">
                <td>{PLACEMENT_LABEL[p.key] ?? p.label}</td>
                <td className="tabular">{p.key === "friends" || p.key === "search" ? "One ad per view" : `${p.spacing} items`}</td>
                <td>{ago(p.updated_at)}</td>
                <td><Switch checked={p.enabled} label={`${PLACEMENT_LABEL[p.key]} ads`} onChange={(v) => setPlace({ row: p, enabled: v })} testId={`ad-placement-${p.key}`} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      <Card
        pad={false}
        title="Campaigns"
        sub="Use real advertisers only. Without one, create a test campaign: members see it labelled “Test ad”. Statistics are totals; no revenue is recorded here."
        actions={<div className="row" style={{ gap: 8 }}>
          <select className="select" aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </select>
          <button className="btn sm primary" onClick={() => setEditing("new")} data-testid="ad-new"><Plus size={14} /> New campaign</button>
        </div>}
      >
        {error ? null : !data ? <SkeletonRows /> : !data.campaigns.length ? <Empty icon={<Megaphone />} title="No campaigns yet" text="No ads are shown. A new campaign starts as a draft." /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Campaign</th><th>Where</th><th>When</th><th>Status</th><th className="tabular">Impressions</th><th className="tabular">Clicks</th><th /></tr></thead>
            <tbody>{data.campaigns.map((c) => (
              <tr key={c.id} data-testid="ad-row">
                <td>
                  <button className="collection-name link" onClick={() => setEditing(c)}>{c.name}</button>
                  <div className="collection-meta">{c.advertiser}{c.is_test ? " · test" : ""}{c.adults_only ? " · 18+" : " · all ages"}</div>
                </td>
                <td>{c.placements.map((p) => PLACEMENT_LABEL[p]).join(", ")}<div className="collection-meta">Max {c.daily_cap} a day per member</div></td>
                <td>{date(c.starts_at)}<div className="collection-meta">{c.ends_at ? `until ${date(c.ends_at)}` : "no end"}</div></td>
                <td><Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>{c.status === "active" && !c.running && <div className="collection-meta">Outside its dates</div>}</td>
                <td className="tabular">{int(c.impressions)}</td>
                <td className="tabular">{int(c.clicks)}<div className="collection-meta">{ctr(c.clicks, c.impressions)}</div></td>
                <td>
                  <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                    {(c.status === "draft" || c.status === "paused") && <button className="btn sm" onClick={() => setChange({ campaign: c, to: "active" })} data-testid="ad-start">Start</button>}
                    {c.status === "active" && <button className="btn sm ghost" onClick={() => setChange({ campaign: c, to: "paused" })}>Pause</button>}
                    {(c.status === "active" || c.status === "paused") && <button className="btn sm ghost" onClick={() => setChange({ campaign: c, to: "ended" })}>End</button>}
                    {c.status === "draft" && c.impressions === 0 && <button className="btn sm ghost icon" aria-label={`Delete ${c.name}`} title="Delete draft" onClick={() => setChange({ campaign: c, to: "delete" })}><X size={14} /></button>}
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      {editing && <CampaignEditor campaign={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => mutate()} />}
      <ActionModal
        open={!!change}
        onClose={() => setChange(null)}
        title={`${verb}: ${change?.campaign.name ?? ""}`}
        tone={change?.to === "delete" || change?.to === "ended" ? "danger" : "primary"}
        description={change?.to === "active" ? "FREE members see it in its placements while its dates allow and the placement is on." : change?.to === "paused" ? "It stops showing right away. You can start it again." : change?.to === "ended" ? "It stops showing for good. Its statistics stay." : "The draft is removed for good."}
        confirmLabel={verb}
        onSubmit={async ({ reason }) => {
          const c = change!.campaign;
          if (change!.to === "delete") await api(`/api/ads/${c.id}`, { method: "DELETE", body: { reason } });
          else await api(`/api/ads/${c.id}`, { method: "PATCH", body: { status: change!.to, expected: c.status, reason } });
          toast("good", change!.to === "delete" ? "Draft deleted" : "Status changed");
          await mutate();
        }}
        testId="ad-status"
      />
      <ActionModal
        open={!!place}
        onClose={() => setPlace(null)}
        title={`${place?.enabled ? "Turn on" : "Turn off"}: ${place ? PLACEMENT_LABEL[place.row.key] : ""}`}
        description={place?.enabled ? "FREE members can see running campaigns in this area. PREMIUM members never see ads." : "No ads are shown in this area any more."}
        confirmLabel={place?.enabled ? "Turn on" : "Turn off"}
        onSubmit={async ({ reason }) => {
          await api(`/api/ads/placements/${place!.row.key}`, { method: "PUT", body: { enabled: place!.enabled, spacing: place!.row.spacing, reason } });
          toast("good", "Placement saved");
          await mutate();
        }}
        testId="ad-placement-change"
      />
    </div>
  );
}

function CampaignEditor({ campaign, onClose, onSaved }: { campaign: Campaign | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState({
    name: campaign?.name ?? "", advertiser: campaign?.advertiser ?? "", headline: campaign?.headline ?? "", body: campaign?.body ?? "", imageUrl: campaign?.image_url ?? "",
    targetUrl: campaign?.target_url ?? "https://", cta: campaign?.cta ?? "Learn more", placements: campaign?.placements ?? (["feed"] as Placement[]),
    startsAt: toLocal(campaign?.starts_at ?? new Date().toISOString()), endsAt: toLocal(campaign?.ends_at ?? null), isTest: campaign?.is_test ?? false,
    adultsOnly: campaign?.adults_only ?? true, dailyCap: String(campaign?.daily_cap ?? 3), priority: String(campaign?.priority ?? 0), reason: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const toggle = (p: Placement) => set("placements", d.placements.includes(p) ? d.placements.filter((x) => x !== p) : [...d.placements, p]);

  const save = async () => {
    setBusy(true);
    setErrors({});
    setMessage("");
    const body = {
      name: d.name.trim(), advertiser: d.advertiser.trim(), headline: d.headline.trim(), body: d.body.trim(), imageUrl: d.imageUrl.trim() || null, targetUrl: d.targetUrl.trim(),
      cta: d.cta.trim(), placements: d.placements, startsAt: fromLocal(d.startsAt), endsAt: fromLocal(d.endsAt), isTest: d.isTest, adultsOnly: d.adultsOnly,
      dailyCap: Math.trunc(Number(d.dailyCap)), priority: Math.trunc(Number(d.priority) || 0), reason: d.reason.trim(),
    };
    try {
      await api(campaign ? `/api/ads/${campaign.id}` : "/api/ads", { method: campaign ? "PUT" : "POST", body });
      toast("good", campaign ? "Campaign saved" : "Draft created. Start it when it's ready.");
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError) { setErrors(e.fields ?? {}); setMessage(e.message === "Invalid request." ? "Check the highlighted fields." : e.message); } else setMessage("Saving failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open wide onClose={onClose} title={campaign ? `Edit ${campaign.name}` : "New campaign"} description={campaign ? `${STATUS_LABEL[campaign.status]} · updated ${ago(campaign.updated_at)}` : "New campaigns are saved as drafts."} testId="ad-editor" footer={<>
      {message && <span className="form-error" role="alert" style={{ marginRight: "auto" }}>{message}</span>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || d.reason.trim().length < 3} onClick={save} data-testid="ad-save">{busy ? "Saving…" : campaign ? "Save changes" : "Create draft"}</button>
    </>}>
      <div className="form-grid">
        <Field label="Internal name" htmlFor="ad-name" error={errors.name}><input id="ad-name" className="input" maxLength={80} value={d.name} onChange={(e) => set("name", e.target.value)} data-testid="ad-name" /></Field>
        <Field label="Advertiser (shown to members)" htmlFor="ad-adv" error={errors.advertiser} hint="The real company or person paying for the ad."><input id="ad-adv" className="input" maxLength={60} value={d.advertiser} onChange={(e) => set("advertiser", e.target.value)} data-testid="ad-advertiser" /></Field>
        <div className="span-2"><Field label="Headline" htmlFor="ad-head" error={errors.headline}><input id="ad-head" className="input" maxLength={80} value={d.headline} onChange={(e) => set("headline", e.target.value)} data-testid="ad-headline" /></Field></div>
        <div className="span-2"><Field label="Text" htmlFor="ad-body" error={errors.body} hint={`${d.body.length}/200`}><textarea id="ad-body" className="textarea" rows={2} maxLength={200} value={d.body} onChange={(e) => set("body", e.target.value)} /></Field></div>
        <Field label="Link (https)" htmlFor="ad-url" error={errors.targetUrl} hint="Opens in a new tab, marked as sponsored."><input id="ad-url" className="input" maxLength={500} value={d.targetUrl} onChange={(e) => set("targetUrl", e.target.value)} data-testid="ad-url" /></Field>
        <Field label="Button text" htmlFor="ad-cta" error={errors.cta}><input id="ad-cta" className="input" maxLength={24} value={d.cta} onChange={(e) => set("cta", e.target.value)} /></Field>
        <div className="span-2"><Field label="Image path (optional)" htmlFor="ad-img" error={errors.imageUrl} hint="Only images served by TOGETHER itself, e.g. /ads/spring.webp, so showing an ad contacts no third party."><input id="ad-img" className="input" maxLength={300} value={d.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} /></Field></div>
        <div className="span-2"><Field label="Placements" error={errors.placements}>
          <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
            {(Object.keys(PLACEMENT_LABEL) as Placement[]).map((p) => (
              <label key={p} className="row" style={{ gap: 6 }}><input type="checkbox" checked={d.placements.includes(p)} onChange={() => toggle(p)} data-testid={`ad-in-${p}`} /> {PLACEMENT_LABEL[p]}</label>
            ))}
          </div>
        </Field></div>
        <Field label="Starts" htmlFor="ad-from" error={errors.startsAt}><input id="ad-from" className="input" type="datetime-local" value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
        <Field label="Ends" htmlFor="ad-until" error={errors.endsAt} hint="Empty: no end"><input id="ad-until" className="input" type="datetime-local" value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></Field>
        <Field label="Max per member and day" htmlFor="ad-cap" error={errors.dailyCap}><input id="ad-cap" className="input tabular" type="number" min={1} max={50} step={1} value={d.dailyCap} onChange={(e) => set("dailyCap", e.target.value)} /></Field>
        <Field label="Priority" htmlFor="ad-prio" error={errors.priority} hint="Higher first; equal ones rotate."><input id="ad-prio" className="input tabular" type="number" min={-100} max={100} step={1} value={d.priority} onChange={(e) => set("priority", e.target.value)} /></Field>
        <Field label="Audience" hint={d.adultsOnly ? "Members under 18 never see it." : "Also shown to members aged 13–17. Only for content suitable for them."}>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={d.adultsOnly} onChange={(e) => set("adultsOnly", e.target.checked)} data-testid="ad-adults" /> Adults only (18+)</label>
        </Field>
        <Field label="Test campaign" hint="Members see it labelled “Test ad”, not as a real advertiser.">
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={d.isTest} onChange={(e) => set("isTest", e.target.checked)} data-testid="ad-test" /> This is a test</label>
        </Field>
        <div className="span-2"><Field label="Reason (saved in the audit log)" htmlFor="ad-reason" error={errors.reason}><input id="ad-reason" className="input" maxLength={1000} value={d.reason} onChange={(e) => set("reason", e.target.value)} data-testid="ad-reason" /></Field></div>
      </div>
    </Modal>
  );
}
