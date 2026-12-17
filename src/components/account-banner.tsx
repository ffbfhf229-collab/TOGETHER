"use client";

import { useState } from "react";
import useSWR from "swr";
import { MailWarning, ShieldAlert, Clock } from "lucide-react";
import { Button, ButtonLink, Input } from "./ui/core";
import { Modal } from "./ui/overlay";
import type { GuardianConsent } from "@/lib/types";
import { useUser } from "./providers";
import { useToast } from "./ui/toast";
import { api } from "@/lib/client";
import { dateTime } from "@/lib/format";

/** Account state the member has to act on: guardian consent, e-mail, suspension. */
export function AccountBanner() {
  const me = useUser();
  if (me.status === "suspended") {
    return (
      <Bar tone="danger" icon={<Clock />}>
        Your account is suspended{me.suspendedUntil ? ` until ${dateTime(me.suspendedUntil)}` : ""}. You can read, but not post, comment or message.
      </Bar>
    );
  }
  if (me.needsGuardian) return <GuardianBar />;
  if (!me.emailVerified) {
    return (
      <Bar tone="accent" icon={<MailWarning />}>
        <span className="flex-1">Verify your e-mail <strong className="font-semibold break-all">{me.email}</strong> to unlock clubs and payments.</span>
        <ButtonLink size="sm" variant="soft" href="/verify-email">Verify e-mail</ButtonLink>
      </Bar>
    );
  }
  return null;
}

function GuardianBar() {
  const toast = useToast();
  const { data, mutate } = useSWR<{ needsGuardian: boolean; consent: GuardianConsent | null; delivery?: string }>("/api/account/guardian");
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [guardianUrl, setGuardianUrl] = useState('');
  const c = data?.consent;
  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const result = await api<{ guardianUrl?: string }>("/api/account/guardian", { body: { guardianEmail: email } });
      if (result.guardianUrl) { setGuardianUrl(result.guardianUrl); await mutate(); return; }
      toast.success("We sent your parent or guardian a new link.");
      setOpen(false);
      setEmail("");
      await mutate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the e-mail.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Bar tone={c?.status === "declined" ? "danger" : "warning"} icon={<ShieldAlert />}>
        <span className="min-w-0 flex-1">
          {c?.status === "declined"
            ? <>Your parent or guardian declined. Friends, chats and posting stay locked. You can ask them again, or use another parent&apos;s e-mail.</>
            : <>Waiting for your parent or guardian{c ? <> (<strong className="font-semibold">{c.guardianEmail}</strong>)</> : null} to confirm your account. Until then, friends, chats and posting are locked.</>}
        </span>
        <Button size="sm" variant="soft" onClick={() => setOpen(true)}>{c?.status === "declined" ? "Ask again" : "Resend or change"}</Button>
      </Bar>
      <Modal open={open} onClose={() => setOpen(false)} title="Ask your parent or guardian" size="sm">
        <p className="text-callout leading-relaxed text-fg-2">{data?.delivery === 'share' ? 'Create a link and share it with your parent or guardian. They must sign in with their own verified adult account using the email below. Only they can agree or decline.' : 'We will email them a new link to agree or decline.'} Earlier links stop working.</p>
        <div className="mt-4">
          <Input label="Parent or guardian e-mail" type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
        </div>
        <Button className="mt-5" block loading={busy} disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)} onClick={send}>{data?.delivery === 'share' ? 'Create parent link' : 'Send link'}</Button>
        {guardianUrl && <div className="mt-4 space-y-3"><Input label="Link for your parent or guardian" value={guardianUrl} readOnly /><Button block variant="soft" onClick={async () => { try { await navigator.clipboard.writeText(guardianUrl); toast.success('Link copied. Share it with your parent or guardian.'); } catch { setError('Select and copy the link above.'); } }}>Copy parent link</Button></div>}
      </Modal>
    </>
  );
}

function Bar({ tone, icon, children }: { tone: "accent" | "warning" | "danger"; icon: React.ReactNode; children: React.ReactNode }) {
  const tones = { accent: "bg-accent-soft text-fg", warning: "bg-warning-soft text-fg", danger: "bg-danger-soft text-fg" };
  const iconTone = { accent: "text-accent", warning: "text-warning", danger: "text-danger" };
  return (
    <div className="px-3 pt-3 sm:px-6 lg:pt-1">
      <div className={`${tones[tone]} mx-auto flex max-w-5xl flex-wrap items-center gap-3 rounded-[18px] px-4 py-2.5 text-caption leading-snug shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--card-hi)] animate-fade-in`}>
        <span className={`${iconTone[tone]} shrink-0 [&_svg]:size-[18px]`}>{icon}</span>
        {children}
      </div>
    </div>
  );
}
