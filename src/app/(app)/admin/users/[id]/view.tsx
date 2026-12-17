"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Avatar, Badge, Button, Card, ErrorState, Input, Select, SectionTitle, Skeleton } from "@/components/ui/core";
import { Confirm, Modal } from "@/components/ui/overlay";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";

type Detail = {
  user: {
    id: string; email: string; role: string; status: string; status_reason: string | null; suspended_until: string | null; plan: string; birth_date: string;
    age_verified: boolean; email_verified_at: string | null; guardian_email: string | null; guardian_consent_at: string | null; created_at: string; last_active_at: string;
    stripe_customer_id: string | null; age: number; is_minor: boolean; needs_guardian: boolean; nickname: string | null; bio: string | null; city: string | null;
    country_code: string | null; languages: string[] | null; avatarUrl: string | null;
  };
  subscriptions: { id: string; plan: string; source: string; status: string; current_period_end: string | null; cancel_at_period_end: boolean; note: string | null; created_at: string }[];
  reports: { id: string; reason: string; target_type: string; status: string; details: string; created_at: string; reporter: string | null }[];
  history: { action: string; details: unknown; created_at: string; actor: string | null }[];
  counts: { posts: number; comments: number; friends: number; blocked_by: number };
};

export function AdminUser({ id }: { id: string }) {
  const me = useUser();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<Detail>(`/api/admin/users/${id}`);
  const [dialog, setDialog] = useState<"suspend" | "ban" | "grant" | "birth" | null>(null);
  const [days, setDays] = useState(7);
  const [grant, setGrant] = useState({ plan: "premium", days: 30, note: "" });
  const [birth, setBirth] = useState("");
  const [confirmRole, setConfirmRole] = useState<string | null>(null);
  const act = async (body: Record<string, unknown>) => {
    try {
      await api(`/api/admin/users/${id}`, { method: "PATCH", body });
      toast.success("Saved");
      setDialog(null);
      setConfirmRole(null);
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  if (isLoading) return <AdminPage title="Member"><Skeleton className="h-96 rounded-card" /></AdminPage>;
  if (error || !data) return <AdminPage title="Member"><ErrorState error={error} retry={() => mutate()} /></AdminPage>;
  const u = data.user;
  const isAdmin = me.role === "admin";
  const self = u.id === me.id;
  return (
    <AdminPage title={u.nickname ?? u.email} subtitle="Member details" width="lg">
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          <Card>
            <div className="flex items-start gap-4">
              <Avatar src={u.avatarUrl} name={u.nickname ?? u.email} size={64} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                  {u.nickname ?? "(no profile)"}
                  <Badge tone={u.status === "active" ? "success" : u.status === "suspended" ? "warning" : "danger"}>{u.status}</Badge>
                  {u.role !== "user" && <Badge tone="accent">{u.role}</Badge>}
                </p>
                <p className="text-callout text-fg-2">{u.email}</p>
                {u.nickname && <Link href={`/u/${u.nickname}`} className="text-caption font-semibold text-accent">Public profile →</Link>}
              </div>
            </div>
            {u.status_reason && <p className="mt-3 rounded-xl bg-surface-2 p-3 text-callout"><strong>Reason:</strong> {u.status_reason}{u.suspended_until && ` · until ${fmtDate(u.suspended_until, true)}`}</p>}
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-callout sm:grid-cols-3">
              <Fact k="Age" v={`${u.age}${u.is_minor ? " (teen)" : ""}`} />
              <Fact k="Birth date" v={String(u.birth_date).slice(0, 10)} />
              <Fact k="Age verified" v={u.age_verified ? "Yes" : "No"} />
              <Fact k="E-mail" v={u.email_verified_at ? `Verified ${fmtDate(u.email_verified_at)}` : "Not verified"} />
              <Fact k="Plan" v={u.plan} />
              <Fact k="Location" v={[u.city, u.country_code].filter(Boolean).join(", ") || "—"} />
              <Fact k="Joined" v={fmtDate(u.created_at)} />
              <Fact k="Last active" v={fmtDate(u.last_active_at, true)} />
              <Fact k="Languages" v={u.languages?.join(", ") || "—"} />
              {u.is_minor && <Fact k="Guardian" v={u.guardian_consent_at ? `Consented ${fmtDate(u.guardian_consent_at)}` : u.needs_guardian ? "Consent missing" : "Not needed"} />}
              <Fact k="Posts / comments" v={`${data.counts.posts} / ${data.counts.comments}`} />
              <Fact k="Friends · blocked by" v={`${data.counts.friends} · ${data.counts.blocked_by}`} />
            </dl>
            {u.bio && <p className="mt-4 border-t border-line pt-3 text-callout text-fg-2">{u.bio}</p>}
          </Card>

          <Card>
            <SectionTitle>Reports about this member</SectionTitle>
            {!data.reports.length ? <p className="text-callout text-fg-2">None.</p> : (
              <ul className="divide-y divide-line text-callout">
                {data.reports.map((r) => (
                  <li key={r.id} className="py-2.5">
                    <p className="flex flex-wrap items-center gap-2"><Badge tone="warning">{r.reason.replace(/_/g, " ")}</Badge><Badge>{r.target_type}</Badge><Badge tone={r.status === "open" ? "danger" : "neutral"}>{r.status}</Badge><span className="ml-auto text-micro text-fg-3">{fmtDate(r.created_at)} · {r.reporter ?? "filter"}</span></p>
                    {r.details && <p className="mt-1 text-fg-2">{r.details}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <SectionTitle>History</SectionTitle>
            {!data.history.length ? <p className="text-callout text-fg-2">No staff actions yet.</p> : (
              <ul className="space-y-2 text-caption">
                {data.history.map((h, i) => (
                  <li key={i} className="flex gap-3"><span className="w-36 shrink-0 text-fg-3">{fmtDate(h.created_at, true)}</span><span className="font-mono">{h.action}</span><span className="ml-auto text-fg-3">{h.actor ?? "system"}</span></li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="space-y-2">
            <SectionTitle>Actions</SectionTitle>
            {self ? <p className="text-callout text-fg-2">You can&apos;t moderate your own account.</p> : (
              <div className="flex flex-wrap gap-2">
                {u.status !== "active" ? <Button size="sm" onClick={() => act({ action: "reinstate" })}>Reinstate</Button> : <Button size="sm" variant="secondary" onClick={() => setDialog("suspend")}>Suspend</Button>}
                {u.status !== "banned" && <Button size="sm" variant="danger" onClick={() => setDialog("ban")}>Ban</Button>}
                {!u.email_verified_at && <Button size="sm" variant="secondary" onClick={() => act({ action: "verify_email" })}>Mark e-mail verified</Button>}
                <Button size="sm" variant="secondary" onClick={() => act({ action: "verify_age", verified: !u.age_verified })}>{u.age_verified ? "Unverify age" : "Mark age verified"}</Button>
                {isAdmin && <Button size="sm" variant="secondary" onClick={() => setDialog("birth")}>Correct birth date</Button>}
              </div>
            )}
          </Card>
          {isAdmin && !self && (
            <Card>
              <SectionTitle>Role</SectionTitle>
              <Select aria-label="Role" value={u.role} onChange={(e) => setConfirmRole(e.target.value)}>
                <option value="user">Member</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Administrator</option>
              </Select>
            </Card>
          )}
          <Card>
            <SectionTitle action={isAdmin && !self ? <Button size="sm" variant="soft" onClick={() => setDialog("grant")}>Grant plan</Button> : undefined}>Subscriptions</SectionTitle>
            {!data.subscriptions.length ? <p className="text-callout text-fg-2">None.</p> : (
              <ul className="divide-y divide-line text-callout">
                {data.subscriptions.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold capitalize">{s.plan} <span className="font-normal text-fg-3">· {s.source === "admin_grant" ? "granted" : s.source}</span></p>
                      <p className="text-micro text-fg-3">{s.status}{s.current_period_end && ` · until ${fmtDate(s.current_period_end)}`}{s.note && ` · ${s.note}`}</p>
                    </div>
                    {isAdmin && s.source === "admin_grant" && s.status === "active" && <Button size="sm" variant="ghost" className="text-danger" onClick={() => act({ action: "revoke_plan", subscriptionId: s.id })}>Revoke</Button>}
                  </li>
                ))}
              </ul>
            )}
            {u.stripe_customer_id && <p className="mt-2 font-mono text-micro text-fg-3">Stripe: {u.stripe_customer_id}</p>}
          </Card>
        </div>
      </div>

      <PromptDialog open={dialog === "suspend"} onClose={() => setDialog(null)} title="Suspend member" label="Reason (sent to the member)" danger confirmLabel="Suspend" onSubmit={(reason) => act({ action: "suspend", days, reason })}>
        <Select label="Duration" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 3, 7, 14, 30, 90, 365].map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}
        </Select>
      </PromptDialog>
      <PromptDialog open={dialog === "ban"} onClose={() => setDialog(null)} title="Ban member" label="Reason (sent to the member)" danger confirmLabel="Ban" onSubmit={(reason) => act({ action: "ban", reason })}>
        <p className="text-callout text-fg-2">The member is signed out everywhere and can&apos;t sign in again.</p>
      </PromptDialog>
      <Modal open={dialog === "grant"} onClose={() => setDialog(null)} title="Grant a plan" size="sm">
        <div className="space-y-4">
          <Select label="Plan" value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value })}><option value="premium">TOGETHER PREMIUM</option></Select>
          <p className="text-caption text-fg-3">TOGETHER CLUB is tied to a verified club and is only bought through Stripe by the club owner.</p>
          <Input label="Days" type="number" min={1} max={3650} value={grant.days} onChange={(e) => setGrant({ ...grant, days: Number(e.target.value) })} />
          <Input label="Note" optional value={grant.note} onChange={(e) => setGrant({ ...grant, note: e.target.value })} placeholder="Giveaway, support case…" />
          <Button block onClick={() => act({ action: "grant_plan", plan: grant.plan, days: grant.days, note: grant.note })}>Grant</Button>
        </div>
      </Modal>
      <Modal open={dialog === "birth"} onClose={() => setDialog(null)} title="Correct birth date" size="sm">
        <p className="text-callout text-fg-2">Only after checking an official document. This can move the member between the teen and adult spaces and signs them out.</p>
        <Input className="mt-4" label="Birth date" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
        <Button block className="mt-4" disabled={!birth} onClick={() => act({ action: "birth_date", birthDate: birth })}>Save and mark verified</Button>
      </Modal>
      <Confirm open={!!confirmRole} onClose={() => setConfirmRole(null)} title="Change role?" text={`Make ${u.nickname ?? u.email} ${confirmRole === "user" ? "a regular member" : `a ${confirmRole}`}?`} onConfirm={() => act({ action: "role", role: confirmRole })} />
    </AdminPage>
  );
}

function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <dt className="text-micro text-fg-3">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
}
