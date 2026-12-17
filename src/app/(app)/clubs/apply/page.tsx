"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BadgeCheck, FileCheck2, Info, ShieldCheck } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, Card, Input, Notice, Select, Textarea } from "@/components/ui/core";
import { CityPicker, CountrySelect, DocumentUpload, ImageDrop, useInterests } from "@/components/pickers";
import { ScheduleEditor } from "@/components/groups";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { ORGANIZATION_TYPES, PLANS, formatEuro } from "@/lib/constants";
import type { ScheduleItem } from "@/lib/types";

export default function ApplyClubPage() {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const interests = useInterests();
  const [f, setF] = useState({
    name: "", categoryId: "", description: "", city: "", cityId: null as number | null, countryCode: "", venueName: "", venueAddress: "", contactEmail: me.email, contactPhone: "", website: "",
    organizationName: "", organizationType: "registered_association", registrationNumber: "", ownerLegalName: "", ownerRole: "", ownerPhone: "", existenceProofUrl: "",
  });
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [logo, setLogo] = useState<{ id: string; url: string } | null>(null);
  const [cover, setCover] = useState<{ id: string; url: string } | null>(null);
  const [idDoc, setIdDoc] = useState<{ id: string; name: string } | null>(null);
  const [authDoc, setAuthDoc] = useState<{ id: string; name: string } | null>(null);
  const [existDoc, setExistDoc] = useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  if (me.isMinor) {
    return (
      <>
        <PageHeader width="sm" title="Register a club" back />
        <PageBody width="sm"><Notice tone="warning">Club owners must be at least 18. Ask a coach or an adult from your club to register it.</Notice></PageBody>
      </>
    );
  }

  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = "At least 3 characters";
    if (!f.categoryId) e.categoryId = "Choose a category";
    if (f.description.trim().length < 30) e.description = "Describe the club (30+ characters)";
    if (f.cityId === null) e.city = "Choose the city from the list";
    if (!f.countryCode) e.countryCode = "Required";
    if (f.venueName.trim().length < 2) e.venueName = "Required";
    if (f.venueAddress.trim().length < 8) e.venueAddress = "Enter the full address";
    if (f.organizationName.trim().length < 2) e.organizationName = "Required";
    if (f.ownerLegalName.trim().length < 3) e.ownerLegalName = "Your full legal name";
    if (f.ownerRole.trim().length < 2) e.ownerRole = "Required";
    if (!/^\+?[0-9 ()/-]{6,24}$/.test(f.ownerPhone.trim())) e.ownerPhone = "Enter a valid phone number";
    if (!idDoc) e.identityDocId = "Upload an ID document";
    if (!authDoc) e.authorizationDocId = "Upload proof that you may act for the organisation";
    if (!f.existenceProofUrl.trim() && !existDoc) e.existence = "Add a public link or a document that shows the club exists";
    if (!confirm) e.confirmAccuracy = "Please confirm";
    setErrors(e);
    if (Object.keys(e).length) {
      toast.error("Please check the highlighted fields.");
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ id: string; slug: string }>("/api/clubs", {
        body: {
          ...f,
          name: f.name.trim(),
          schedule,
          logoId: logo?.id ?? null,
          coverId: cover?.id ?? null,
          identityDocId: idDoc!.id,
          authorizationDocId: authDoc!.id,
          existenceDocId: existDoc?.id ?? null,
          confirmAccuracy: true,
        },
      });
      toast.success("Application sent. We'll e-mail you when it's reviewed.");
      router.replace(`/clubs/${r.slug}/manage`);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error(err);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader width="sm" title="Register a club" subtitle="Verified clubs only" back />
      <PageBody width="sm" className="space-y-5">
        <Card>
          <div className="flex gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center text-accent"><BadgeCheck className="size-6" /></span>
            <div className="text-callout text-fg-2">
              <p className="text-[16px] font-semibold text-fg">How verification works</p>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>Send the club details and documents below.</li>
                <li>Our team checks your identity, your authority to act for the organisation, and that the club exists. A person reviews every application, so it can take a few working days.</li>
                <li>Once verified, activate {PLANS.club.name} (from {formatEuro(PLANS.club.monthlyCents ?? 0)}/month) to publish the club. You&apos;re never charged while in review.</li>
              </ol>
              <p className="mt-2">Documents are encrypted, only seen by our verification team, and deleted 30 days after the decision.</p>
            </div>
          </div>
        </Card>
        {!me.emailVerified && <Notice tone="warning">Confirm your e-mail address first (see the banner at the top), then come back here.</Notice>}

        <Section title="The club">
          <Input label="Club name" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={80} error={errors.name} />
          <Select label="Category" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)} error={errors.categoryId}>
            <option value="">Choose a category</option>
            {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
          <Textarea label="Description" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={3000} counter rows={5} error={errors.description} placeholder="Who you are, what you do, who can join, what it costs…" />
          <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
            <div>
              <p className="mb-1.5 text-caption font-semibold text-fg-2">Logo</p>
              <ImageDrop purpose="club_logo" url={logo?.url ?? null} onUploaded={(m) => setLogo({ id: m.id, url: m.url })} onClear={() => setLogo(null)} aspect="aspect-square" label="Logo" />
            </div>
            <div>
              <p className="mb-1.5 text-caption font-semibold text-fg-2">Cover image</p>
              <ImageDrop purpose="club_cover" url={cover?.url ?? null} onUploaded={(m) => setCover({ id: m.id, url: m.url })} onClear={() => setCover(null)} aspect="aspect-[16/7]" label="Add a cover" />
            </div>
          </div>
        </Section>

        <Section title="Venue and schedule">
          <div className="grid gap-4 sm:grid-cols-2">
            <CountrySelect value={f.countryCode} onChange={(v) => setF((x) => ({ ...x, countryCode: v, ...(v === x.countryCode ? {} : { city: "", cityId: null }) }))} error={errors.countryCode} />
            <CityPicker countryCode={f.countryCode} value={{ id: f.cityId, name: f.city }} onChange={(v) => setF((x) => ({ ...x, city: v.name, cityId: v.id }))} error={errors.city} />
          </div>
          <Input label="Venue name" value={f.venueName} onChange={(e) => set("venueName", e.target.value)} maxLength={100} error={errors.venueName} placeholder="Sportpark Nord, Hall 2" />
          <Input label="Official address" value={f.venueAddress} onChange={(e) => set("venueAddress", e.target.value)} maxLength={200} error={errors.venueAddress} hint="Shown publicly only after verification. Must be a public venue, never a private home." />
          <div>
            <p className="mb-1.5 text-caption font-semibold text-fg-2">Regular times <span className="font-normal text-fg-3">(optional)</span></p>
            <ScheduleEditor value={schedule} onChange={setSchedule} />
          </div>
        </Section>

        <Section title="Contact">
          <Input label="Club e-mail" type="email" value={f.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} error={errors.contactEmail} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Club phone" optional value={f.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} error={errors.contactPhone} />
            <Input label="Website" optional value={f.website} onChange={(e) => set("website", e.target.value)} placeholder="https://" error={errors.website} />
          </div>
        </Section>

        <Section title="Organisation">
          <Input label="Legal name of the organisation" value={f.organizationName} onChange={(e) => set("organizationName", e.target.value)} error={errors.organizationName} placeholder="FC Beispiel e.V." />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Type" value={f.organizationType} onChange={(e) => set("organizationType", e.target.value)}>
              {Object.entries(ORGANIZATION_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Input label="Register number" optional value={f.registrationNumber} onChange={(e) => set("registrationNumber", e.target.value)} placeholder="VR 12345" />
          </div>
        </Section>

        <Section title="Your verification" icon={<ShieldCheck />}>
          <Notice icon={<Info />}>Only our verification team sees these details. They are never shown on the club page.</Notice>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Your full legal name" value={f.ownerLegalName} onChange={(e) => set("ownerLegalName", e.target.value)} error={errors.ownerLegalName} />
            <Input label="Your role" value={f.ownerRole} onChange={(e) => set("ownerRole", e.target.value)} error={errors.ownerRole} placeholder="Chairperson, head coach…" />
          </div>
          <Input label="Your phone" value={f.ownerPhone} onChange={(e) => set("ownerPhone", e.target.value)} error={errors.ownerPhone} hint="We may call to confirm your application." />
          <DocumentUpload label="ID document (passport or ID card)" hint="You may black out the ID number and photo, but name and birth date must be readable." value={idDoc} onUploaded={setIdDoc} />
          {errors.identityDocId && <p className="-mt-2 text-caption text-danger">{errors.identityDocId}</p>}
          <DocumentUpload label="Proof of authority" hint="Register extract, board resolution or a signed letter from the organisation" value={authDoc} onUploaded={setAuthDoc} />
          {errors.authorizationDocId && <p className="-mt-2 text-caption text-danger">{errors.authorizationDocId}</p>}
          <Input label="Public proof the club exists" optional value={f.existenceProofUrl} onChange={(e) => set("existenceProofUrl", e.target.value)} placeholder="https:// link to official website, register or association listing" error={errors.existenceProofUrl} />
          <DocumentUpload label="…or a document (optional)" hint="Membership flyer, venue rental contract, press article" value={existDoc} onUploaded={setExistDoc} />
          {errors.existence && <p className="-mt-2 text-caption text-danger">{errors.existence}</p>}
          <label className="flex items-start gap-3 border-t border-line pt-4 text-callout">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 size-5 accent-[var(--accent)]" />
            <span className={errors.confirmAccuracy ? "text-danger" : undefined}>
              I confirm that the information is true and that I&apos;m allowed to represent this organisation. False information leads to rejection and account closure. See the <Link href="/legal/terms" className="font-semibold text-accent">Terms</Link>.
            </span>
          </label>
        </Section>

        <Button size="lg" block loading={busy} disabled={!me.emailVerified} onClick={submit}><FileCheck2 className="size-5" /> Send for verification</Button>
      </PageBody>
    </>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="space-y-4">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold [&_svg]:size-5 [&_svg]:text-accent">{icon}{title}</h2>
      {children}
    </Card>
  );
}
