"use client";

import { useState } from "react";
import useSWR from "swr";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, ButtonLink, Notice, Spinner } from "@/components/ui/core";
import { api, errorMessage } from "@/lib/client";

type Info = { nickname: string; age: number; consentAge: number; policyVersion: string };

/** The page a parent or guardian opens from the consent e-mail: read, then agree or decline. */
export function GuardianConsentView({ token }: { token: string }) {
  const { data, error, isLoading } = useSWR<Info>(token ? `/api/auth/guardian-consent?token=${encodeURIComponent(token)}` : null, { revalidateOnFocus: false, shouldRetryOnError: false });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<"grant" | "decline" | null>(null);
  const [done, setDone] = useState<"grant" | "decline" | null>(null);
  const [failed, setFailed] = useState("");

  const decide = async (decision: "grant" | "decline") => {
    setBusy(decision);
    try {
      await api("/api/auth/guardian-consent", { body: { token, decision } });
      setDone(decision);
    } catch (e) {
      setFailed(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (!token) {
    return <AuthFrame title="Parental consent"><Notice tone="danger">This link is incomplete. Open it from the e-mail again.</Notice></AuthFrame>;
  }
  if (done) {
    return (
      <AuthFrame title={done === "grant" ? "Thank you" : "Decision recorded"}>
        <Notice tone={done === "grant" ? "success" : "accent"} icon={done === "grant" ? <CheckCircle2 /> : <XCircle />}>
          {done === "grant"
            ? "Your consent was recorded with today's date and our current policy version. Your child can now use TOGETHER. You can withdraw consent or ask us to delete the account at any time through Help & support or the contact on our imprint."
            : "You declined. The account stays locked: it can't post, chat, add friends or appear in friend search. We let your child know. To have the account deleted, contact us through the address on our imprint."}
        </Notice>
      </AuthFrame>
    );
  }
  if (isLoading) {
    return <AuthFrame title="Parental consent"><div className="flex items-center gap-3 text-fg-2"><Spinner /> Loading the request…</div></AuthFrame>;
  }
  if (error || !data) {
    return <AuthFrame title="Parental consent"><div className="space-y-4"><Notice tone="danger">{errorMessage(error)}</Notice><ButtonLink href={`/login?next=${encodeURIComponent(`/guardian-consent?token=${token}`)}`}>Sign in as the parent or guardian</ButtonLink><p className="text-callout text-fg-2">Use your own verified adult account. If needed, create an account with the email your child named, then open this link again.</p></div></AuthFrame>;
  }
  return (
    <AuthFrame title="Parental consent" subtitle={`For the account “${data.nickname}”`}>
      <div className="space-y-5 text-body leading-relaxed text-fg-2">
        <p>
          Someone aged <strong className="text-fg">{data.age}</strong> created the TOGETHER account <strong className="text-fg">{data.nickname}</strong> and named you as their parent or guardian. Our policy asks a parent or guardian to agree for members under {data.consentAge}.
        </p>
        <div className="border-y border-line py-4">
          <p className="flex items-center gap-2 font-semibold text-fg"><ShieldCheck className="size-[18px] text-accent" /> How TOGETHER protects members under 18</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-callout">
            <li>They are only matched with and messaged by other members under 18. Adults can&apos;t contact them.</li>
            <li>City and age are hidden by default; exact locations are never shown.</li>
            <li>Anything can be reported or blocked, and reports are reviewed by people.</li>
          </ul>
        </div>
        <div className="text-callout">
          <p className="font-semibold text-fg">What we process</p>
          <p className="mt-1">Nickname, e-mail, date of birth, the profile details and interests your child adds, and the posts and messages they write. Details are in the <a className="font-semibold text-accent" href="/legal/privacy" target="_blank">Privacy Policy</a> and <a className="font-semibold text-accent" href="/legal/terms" target="_blank">Terms</a>. You can withdraw consent or request deletion at any time.</p>
        </div>
        <label className="flex items-start gap-3 rounded-2xl bg-accent-soft p-4 text-callout text-fg">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" />
          <span>I am the parent or legal guardian of this child, I have read the information above, and I agree that they may use TOGETHER (policy version {data.policyVersion}).</span>
        </label>
        {failed && <Notice tone="danger">{failed}</Notice>}
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button size="lg" block disabled={!agree} loading={busy === "grant"} onClick={() => decide("grant")}>I consent</Button>
          <Button size="lg" variant="secondary" block loading={busy === "decline"} onClick={() => decide("decline")}>I don&apos;t consent</Button>
        </div>
        <p className="text-caption text-fg-3">We record your decision with the date, the policy version, and a one-way fingerprint of your network address as proof.</p>
      </div>
    </AuthFrame>
  );
}
