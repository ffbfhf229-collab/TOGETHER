"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { CheckCircle2, MailCheck, MailWarning, RotateCw } from "lucide-react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, ButtonLink, Notice, Spinner } from "@/components/ui/core";
import { api, ApiError, errorMessage } from "@/lib/client";
import { cn } from "@/lib/cn";

type Me = { email: string; verified: boolean; onboarded: boolean } | null;

const COOLDOWN = 60;

export function VerifyEmailView({ token, justSent, me, mailConfigured, firebase = false }: { token: string; justSent: boolean; me: Me; mailConfigured: boolean; firebase?: boolean }) {
  const router = useRouter();
  const [phase, setPhase] = useState<"link" | "code" | "done">(token ? "link" : me?.verified ? "done" : "code");
  const [linkError, setLinkError] = useState("");
  const ran = useRef(false);
  const next = !me ? { href: "/login", label: "Sign in" } : me.onboarded ? { href: "/home", label: "Open TOGETHER" } : { href: "/onboarding", label: "Continue: set up your profile" };

  // The link from the e-mail verifies on its own; the token is single use.
  useEffect(() => {
    if (!token || ran.current) return;
    ran.current = true;
    api("/api/auth/verify-email", { body: { token } })
      .then(() => {
        setPhase("done");
        router.refresh();
      })
      .catch((e) => {
        setLinkError(errorMessage(e));
        setPhase("code");
      });
  }, [token, router]);

  if (phase === "done") {
    return (
      <AuthFrame photo="friends" title="Your e-mail is verified">
        <div className="space-y-6">
          <SuccessMark />
          <p className="text-body leading-relaxed text-fg-2">Thanks! Your e-mail address is confirmed. Clubs, payments and password recovery are unlocked.</p>
          <ButtonLink href={next.href} size="lg" block>{next.label}</ButtonLink>
        </div>
      </AuthFrame>
    );
  }

  if (phase === "link") {
    return (
      <AuthFrame title="Verifying your e-mail…">
        <div className="flex items-center gap-3 text-fg-2" role="status"><Spinner /> Checking the link…</div>
      </AuthFrame>
    );
  }

  if (!me) {
    return (
      <AuthFrame title="Verify your e-mail">
        <div className="space-y-5">
          {linkError && <Notice tone="danger">{linkError}</Notice>}
          <p className="text-body leading-relaxed text-fg-2">{firebase ? 'Sign in to check your email verification or request a new link.' : 'Sign in to enter the 6-digit code from the e-mail or to get a new one.'}</p>
          <ButtonLink href="/login?next=/verify-email" size="lg" block>Sign in</ButtonLink>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      photo="friends"
      title="Check your inbox"
      subtitle={
        firebase ? <>Open the verification link sent to <strong className="font-semibold break-all text-fg">{me.email}</strong>, then return here to check your status.</> : mailConfigured
          ? <>We sent a link and a 6-digit code to <strong className="font-semibold break-all text-fg">{me.email}</strong>. Use either one.</>
          : <>Confirm <strong className="font-semibold break-all text-fg">{me.email}</strong> with the link or the 6-digit code from the verification e-mail.</>
      }
    >
      {firebase ? <FirebaseVerification onVerified={() => { setPhase('done'); router.refresh(); }} /> : <CodeForm
        linkError={linkError}
        justSent={justSent}
        mailConfigured={mailConfigured}
        onVerified={() => {
          setPhase("done");
          router.refresh();
        }}
      />}
      <div className="mt-8 space-y-2 text-callout text-fg-2">
        <p>
          Wrong address? You can change it in <Link href="/settings?tab=account" className="font-semibold text-accent hover:underline">Settings</Link> after you continue.
        </p>
        <Link href={next.href} className="font-medium text-fg-3 hover:text-fg">I&apos;ll do this later</Link>
      </div>
    </AuthFrame>
  );
}

function FirebaseVerification({ onVerified }: { onVerified: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [wait, setWait] = useState(0);
  useEffect(() => { if (wait > 0) { const timer = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(timer); } }, [wait]);
  const check = async () => {
    setBusy(true); setMessage('');
    try {
      const result = await api<{ user: { emailVerified: boolean } | null }>('/api/auth/me');
      if (result.user?.emailVerified) onVerified();
      else setMessage('Your email is not verified yet. Open the link in your inbox, then check again.');
    } catch (e) { setMessage(errorMessage(e)); } finally { setBusy(false); }
  };
  const resend = async () => {
    setBusy(true); setMessage('');
    try {
      const result = await api<{ alreadyVerified?: boolean }>('/api/auth/resend-verification', { method: 'POST' });
      if (result.alreadyVerified) return onVerified();
      setMessage('A new verification link was sent. Check your inbox and spam folder.'); setWait(COOLDOWN);
    } catch (e) { setMessage(errorMessage(e)); } finally { setBusy(false); }
  };
  return <div className="space-y-4">
    <Button size="lg" block loading={busy} onClick={check}>Check verification status</Button>
    <Button variant="soft" block disabled={busy || wait > 0} onClick={resend}>{wait ? `Send again in ${wait}s` : 'Send a new verification link'}</Button>
    {message && <Notice>{message}</Notice>}
  </div>;
}

function CodeForm({ linkError, justSent, mailConfigured, onVerified }: { linkError: string; justSent: boolean; mailConfigured: boolean; onVerified: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(linkError);
  const [resend, setResend] = useState<{ busy: boolean; info?: string; tone?: "success" | "warning" | "danger" }>({ busy: false });
  const [wait, setWait] = useState(justSent ? COOLDOWN : 0);
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (value = code) => {
    if (!/^\d{6}$/.test(value) || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/auth/verify-email/code", { body: { code: value } });
      onVerified();
    } catch (e) {
      setError(errorMessage(e));
      // A closed request ("too many wrong codes", "expired") needs a new e-mail; anything else can be retyped.
      if (e instanceof ApiError && (e.fields?.code === "Locked" || e.fields?.code === "Expired")) setCode("");
      else input.current?.select();
      setBusy(false);
    }
  };

  const sendAgain = async () => {
    setResend({ busy: true });
    try {
      const r = await api<{ delivered?: boolean; configured?: boolean; alreadyVerified?: boolean }>("/api/auth/resend-verification", { method: "POST" });
      if (r.alreadyVerified) return onVerified();
      setCode("");
      setError("");
      setWait(COOLDOWN);
      setResend(r.delivered
        ? { busy: false, tone: "success", info: "Sent. The new link and code replace the previous ones." }
        : { busy: false, tone: "warning", info: "A new code was created, but this server can't send e-mail yet (see below)." });
    } catch (e) {
      setResend({ busy: false, tone: "danger", info: errorMessage(e) });
    }
  };

  const slots = Array.from({ length: 6 }, (_, i) => code[i] ?? "");
  return (
    <div className="space-y-5">
      {!mailConfigured && (
        <Notice tone="warning" icon={<MailWarning />}>
          <strong>E-mail isn&apos;t set up on this server yet</strong>, so the message can&apos;t reach your inbox. The administrator has to connect Gmail (GMAIL_USER and GMAIL_APP_PASSWORD) or another SMTP service. You can continue and verify later.
        </Notice>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        <label htmlFor="verify-code" className="block text-callout font-semibold">6-digit code</label>
        <div className="relative" onClick={() => input.current?.focus()}>
          <input
            ref={input}
            id="verify-code"
            name="code"
            value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(v);
              if (error) setError("");
              if (v.length === 6) void submit(v);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            autoFocus
            disabled={busy}
            aria-invalid={!!error}
            aria-describedby={error ? "verify-code-error" : undefined}
            className="absolute inset-0 z-10 size-full cursor-text opacity-0"
          />
          <div aria-hidden className="grid grid-cols-6 gap-2 sm:gap-2.5">
            {slots.map((d, i) => {
              const active = focused && (i === code.length || (code.length === 6 && i === 5));
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.04 * i, duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className={cn(
                    "flex aspect-[4/5] items-center justify-center rounded-[14px] border bg-surface/70 font-mono text-[26px] font-semibold tabular transition-[border-color,box-shadow] duration-150 sm:text-[28px]",
                    error ? "border-danger" : active ? "border-accent shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_18%,transparent)]" : d ? "border-line-strong" : "border-line",
                  )}
                >
                  {d}
                  {active && !d && <span className="h-7 w-0.5 animate-pulse rounded-full bg-accent" />}
                </motion.div>
              );
            })}
          </div>
        </div>
        {error && <p id="verify-code-error" role="alert" className="text-callout text-danger">{error}</p>}
        <Button type="submit" size="lg" block loading={busy} disabled={code.length !== 6}>
          <MailCheck className="size-4" /> Verify e-mail
        </Button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-surface-2/60 px-4 py-3 text-callout">
        <span className="text-fg-2">Nothing arrived? Check spam, or</span>
        <Button variant="soft" size="sm" loading={resend.busy} disabled={wait > 0} onClick={sendAgain}>
          <RotateCw className="size-3.5" /> {wait > 0 ? `Send again in ${wait}s` : "Send a new code"}
        </Button>
      </div>
      {resend.info && <Notice tone={resend.tone}>{resend.info}</Notice>}
    </div>
  );
}

// Reduced motion is handled app-wide (MotionConfig reducedMotion="user"): the same
// initial state on server and client, transforms skipped for those who asked.
function SuccessMark() {
  return (
    <motion.div
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 18 }}
      className="flex size-16 items-center justify-center text-success"
    >
      <CheckCircle2 className="size-8" />
    </motion.div>
  );
}
