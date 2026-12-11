"use client";

import { useState } from "react";
import useSWR from "swr";
import { Pencil, Plus, Scale, Trash2 } from "lucide-react";
import { AdminPage, StatTile, fmtDate } from "@/components/admin";
import { Badge, Button, Card, ErrorState, Input, Notice, Skeleton, Textarea } from "@/components/ui/core";
import { Confirm, Modal } from "@/components/ui/overlay";
import { CountrySelect } from "@/components/pickers";
import { useToast } from "@/components/ui/toast";
import { useUser } from "@/components/providers";
import { api, ApiError } from "@/lib/client";
import { getCountry } from "@/lib/geo";

const countryName = (code: string) => { const c = getCountry(code); return c ? `${c.flag} ${c.name}` : code; };

type Policy = { jurisdiction: string; minimumAge: number; consentAge: number; policyVersion: string; legalNote: string; updatedAt: string; updatedBy: string | null };
type Data = { items: Policy[]; consents: { pending: number; declined: number; granted: number } };

export default function AdminConsent() {
  const me = useUser();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<Data>("/api/admin/consent-policies");
  const [edit, setEdit] = useState<Partial<Policy> | null>(null);
  const [remove, setRemove] = useState<Policy | null>(null);
  const admin = me.role === "admin";
  return (
    <AdminPage
      title="Age & consent"
      subtitle="Minimum age and parental-consent age per country"
      width="lg"
      actions={admin && <Button size="sm" onClick={() => setEdit({ jurisdiction: "", minimumAge: 13, consentAge: 16, policyVersion: new Date().toISOString().slice(0, 7), legalNote: "" })}><Plus className="size-4" /> Country rule</Button>}
    >
      <Notice tone="warning" icon={<Scale />} className="mb-6">
        These thresholds are product settings, not proof of legal compliance. GDPR Art. 8 lets each EU state set the age of digital consent between 13 and 16 (Germany: 16) where processing relies on consent, and youth-protection law adds further duties. Set a rule per country after legal review; the default applies everywhere else. Changes apply immediately and are logged.
      </Notice>
      {data && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <StatTile label="Waiting for a parent" value={data.consents.pending} />
          <StatTile label="Consent granted" value={data.consents.granted} />
          <StatTile label="Consent declined" value={data.consents.declined} tone={data.consents.declined ? "warning" : undefined} />
        </div>
      )}
      {isLoading ? <Skeleton className="h-48 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : (
        <Card className="divide-y divide-line">
          {data!.items.map((p) => (
            <div key={p.jurisdiction} className="flex flex-wrap items-start gap-4 p-4 sm:p-5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {p.jurisdiction === "*" ? "Default (all other countries)" : countryName(p.jurisdiction)}
                  <Badge>{p.policyVersion}</Badge>
                </p>
                <p className="mt-1 text-callout text-fg-2">
                  Minimum age <strong className="text-fg">{p.minimumAge}</strong> · Parent must consent under <strong className="text-fg">{p.consentAge}</strong>
                </p>
                {p.legalNote && <p className="mt-2 text-caption leading-relaxed text-fg-3">{p.legalNote}</p>}
                <p className="mt-2 text-micro text-fg-3">Updated {fmtDate(p.updatedAt)}{p.updatedBy ? ` by ${p.updatedBy}` : ""}</p>
              </div>
              {admin && (
                <div className="flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setEdit(p)}><Pencil className="size-4" /> Edit</Button>
                  {p.jurisdiction !== "*" && <Button size="sm" variant="ghost" onClick={() => setRemove(p)} aria-label="Remove"><Trash2 className="size-4" /></Button>}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}
      {edit && <EditPolicy initial={edit} isNew={!data?.items.some((p) => p.jurisdiction === edit.jurisdiction)} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void mutate(); toast.success("Rule saved"); }} />}
      <Confirm
        open={!!remove}
        onClose={() => setRemove(null)}
        title="Remove this country rule?"
        text="Members in this country will fall back to the default rule."
        confirmLabel="Remove"
        danger
        onConfirm={async () => {
          try {
            await api(`/api/admin/consent-policies?jurisdiction=${remove!.jurisdiction}`, { method: "DELETE" });
            setRemove(null);
            void mutate();
          } catch (e) {
            toast.error(e);
          }
        }}
      />
    </AdminPage>
  );
}

function EditPolicy({ initial, isNew, onClose, onSaved }: { initial: Partial<Policy>; isNew: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    jurisdiction: initial.jurisdiction ?? "", minimumAge: String(initial.minimumAge ?? 13), consentAge: String(initial.consentAge ?? 16),
    policyVersion: initial.policyVersion ?? "", legalNote: initial.legalNote ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await api("/api/admin/consent-policies", { method: "PUT", body: { ...f, minimumAge: Number(f.minimumAge), consentAge: Number(f.consentAge) } });
      onSaved();
    } catch (e) {
      setErrors(e instanceof ApiError && e.fields ? e.fields : { _: e instanceof Error ? e.message : "Couldn't save" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={isNew ? "Add a country rule" : "Edit rule"} size="sm">
      <div className="space-y-4">
        {isNew ? (
          <CountrySelect value={f.jurisdiction} onChange={(v) => setF({ ...f, jurisdiction: v })} error={errors.jurisdiction} />
        ) : (
          <p className="font-semibold">{f.jurisdiction === "*" ? "Default (all other countries)" : countryName(f.jurisdiction)}</p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input label="Minimum age" type="number" min={13} max={21} value={f.minimumAge} onChange={(e) => setF({ ...f, minimumAge: e.target.value })} error={errors.minimumAge} />
          <Input label="Parent consent under" type="number" min={13} max={21} value={f.consentAge} onChange={(e) => setF({ ...f, consentAge: e.target.value })} error={errors.consentAge} />
        </div>
        <Input label="Policy version" value={f.policyVersion} onChange={(e) => setF({ ...f, policyVersion: e.target.value })} error={errors.policyVersion} hint="Recorded with every consent decision." />
        <Textarea label="Legal note" optional value={f.legalNote} maxLength={1000} counter onChange={(e) => setF({ ...f, legalNote: e.target.value })} hint="Who reviewed this and on what basis." />
        {errors._ && <Notice tone="danger">{errors._}</Notice>}
        <Button block loading={busy} onClick={save} disabled={!f.jurisdiction}>Save rule</Button>
      </div>
    </Modal>
  );
}
