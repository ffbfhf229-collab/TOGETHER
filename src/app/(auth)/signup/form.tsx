"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, AtSign, Check, Eye, EyeOff, Lock, Mail, ShieldCheck, User, X } from "lucide-react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, Input, Notice } from "@/components/ui/core";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { ageOn } from "@/lib/validation";
import { CountrySelect } from "@/components/pickers";

type Policy = { minimumAge: number; consentAge: number; policyVersion: string };

type Errors = Record<string, string>;

function strength(pw: string) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}

export function SignupForm() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ displayName: "", nickname: "", email: "", password: "", passwordConfirm: "", birthDate: "", residenceCountry: "", guardianEmail: "", guardianConfirmed: false, acceptTerms: false, acceptPrivacy: false, marketing: false });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<{ value: string; available: boolean | null; reason?: string } | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const value = f.nickname;
    if (value.length < 3) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await api<{ available: boolean; reason?: string }>(`/api/auth/nickname?value=${encodeURIComponent(value)}`, { signal: ctrl.signal });
        setCheck({ value, available: r.available, reason: r.reason });
      } catch {
        if (!ctrl.signal.aborted) setCheck({ value, available: null });
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [f.nickname]);
  const nick =
    f.nickname.length < 3
      ? { checking: false, available: null as boolean | null, reason: undefined as string | undefined }
      : check?.value === f.nickname
        ? { checking: false, available: check.available, reason: check.reason }
        : { checking: true, available: null, reason: undefined };

  const age = useMemo(() => (/^\d{4}-\d{2}-\d{2}$/.test(f.birthDate) ? ageOn(f.birthDate) : null), [f.birthDate]);
  // The age rules depend on where the member lives (set by TOGETHER per country).
  const { data: policy } = useSWR<Policy>(f.residenceCountry ? `/api/auth/consent-policy?country=${f.residenceCountry}` : null, { revalidateOnFocus: false });
  const needsGuardian = age !== null && !!policy && age >= policy.minimumAge && age < policy.consentAge;
  const pw = strength(f.password);

  const next = () => {
    const e: Errors = {};
    if (step === 0) {
      if (!f.displayName.trim()) e.displayName = "Enter your name";
      else if (f.displayName.trim().length > 40) e.displayName = "At most 40 characters";
      if (!/^[A-Za-z0-9_.]{3,24}$/.test(f.nickname)) e.nickname = "3–24 letters, numbers, _ or .";
      else if (nick.available === false) e.nickname = nick.reason ?? "This nickname is taken";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = "Enter a valid e-mail address";
      if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) e.password = "At least 8 characters with a letter and a number";
      if (!f.passwordConfirm) e.passwordConfirm = "Type the password again";
      else if (f.passwordConfirm !== f.password) e.passwordConfirm = "The passwords don't match";
    }
    if (step === 1) {
      if (!f.residenceCountry) e.residenceCountry = "Choose the country you live in";
      if (age === null) e.birthDate = "Enter your date of birth";
      else if (age < (policy?.minimumAge ?? 13)) e.birthDate = `You must be at least ${policy?.minimumAge ?? 13} years old to use TOGETHER`;
      else if (age > 110) e.birthDate = "Enter a valid date of birth";
      if (f.residenceCountry && !policy) return; // the button shows a spinner until the rules are loaded
      if (needsGuardian) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.guardianEmail)) e.guardianEmail = "Enter your parent's or guardian's e-mail";
        else if (f.guardianEmail.toLowerCase() === f.email.toLowerCase()) e.guardianEmail = "Use your parent's or guardian's own e-mail";
        if (!f.guardianConfirmed) e.guardianConfirmed = "Your parent or guardian must agree";
      }
    }
    setErrors(e);
    if (!Object.keys(e).length) setStep((s) => s + 1);
  };

  const submit = async () => {
    const e: Errors = {};
    if (!f.acceptTerms) e.acceptTerms = "Required";
    if (!f.acceptPrivacy) e.acceptPrivacy = "Required";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api("/api/auth/signup", {
        body: { ...f, displayName: f.displayName.trim(), guardianEmail: needsGuardian ? f.guardianEmail : "", guardianConfirmed: needsGuardian ? f.guardianConfirmed : undefined },
      });
      router.replace("/verify-email?sent=1");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setErrors(err.fields);
        if (err.fields.displayName || err.fields.nickname || err.fields.email || err.fields.password || err.fields.passwordConfirm) setStep(0);
        else if (err.fields.birthDate || err.fields.guardianEmail || err.fields.guardianConfirmed || err.fields.residenceCountry) setStep(1);
      } else {
        setErrors({ _: err instanceof Error ? err.message : "Something went wrong" });
      }
      setBusy(false);
    }
  };

  const steps = ["Account", "Age", "Consent"];
  return (
    <AuthFrame photo="hikers" title="Create your account" subtitle="It takes a minute. Next, you'll pick your interests.">
      <ol className="mb-8 grid grid-cols-3 gap-2" aria-label={`Step ${step + 1} of ${steps.length}`}>
        {steps.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className="flex flex-col gap-2">
            <span className={cn("h-1 rounded-full transition-colors duration-500", i < step ? "bg-accent" : i === step ? "bg-accent-gradient" : "bg-surface-3")} />
            <span className={cn("flex items-center gap-1.5 text-micro font-semibold", i === step ? "text-fg" : "text-fg-3")}>
              {i < step ? <Check className="size-3.5 text-accent" /> : <span className="tabular">{i + 1}</span>}
              {s}
            </span>
          </li>
        ))}
      </ol>
      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.25 }}>
          {step === 0 && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); next(); }}>
              <Input label="Name" autoComplete="name" value={f.displayName} maxLength={40} onChange={(e) => set("displayName", e.target.value)} leading={<User />} placeholder="Alex Kim" error={errors.displayName} hint="Shown on your profile." />
              <Input
                label="Nickname"
                autoComplete="username"
                value={f.nickname}
                onChange={(e) => set("nickname", e.target.value.trim())}
                leading={<AtSign />}
                placeholder="your.name"
                error={errors.nickname}
                hint={nick.checking ? "Checking…" : nick.available === true ? "✓ Available" : nick.available === false ? (nick.reason ?? "This nickname is taken") : "This is how people find you. You can change it later."}
                trailing={nick.available === true ? <Check className="mr-2 size-5 text-success" /> : nick.available === false ? <X className="mr-2 size-5 text-danger" /> : null}
              />
              <Input label="E-mail" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} leading={<Mail />} placeholder="you@example.com" error={errors.email} />
              <div>
                <Input
                  label="Password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={f.password}
                  onChange={(e) => set("password", e.target.value)}
                  leading={<Lock />}
                  error={errors.password}
                  trailing={
                    <button type="button" onClick={() => setShow((s) => !s)} className="flex size-9 items-center justify-center rounded-[10px] text-fg-3 transition-colors hover:text-fg" aria-label={show ? "Hide password" : "Show password"}>
                      {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                    </button>
                  }
                />
                {f.password && (
                  <div className="mt-2 flex gap-1.5" aria-hidden>
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i < pw ? (pw <= 1 ? "bg-danger" : pw === 2 ? "bg-warning" : "bg-success") : "bg-surface-3")} />
                    ))}
                  </div>
                )}
              </div>
              <Input
                label="Confirm password"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={f.passwordConfirm}
                onChange={(e) => set("passwordConfirm", e.target.value)}
                leading={<Lock />}
                error={errors.passwordConfirm}
                trailing={f.passwordConfirm && f.passwordConfirm === f.password ? <Check className="mr-2 size-5 text-success" aria-label="Passwords match" /> : null}
              />
              <Button type="submit" size="lg" block>Continue</Button>
            </form>
          )}
          {step === 1 && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); next(); }}>
              <Input label="Date of birth" type="date" value={f.birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set("birthDate", e.target.value)} error={errors.birthDate} hint="Used to keep age groups separate. Your exact birthday is never shown." />
              <CountrySelect label="Where do you live?" value={f.residenceCountry} onChange={(v) => set("residenceCountry", v)} error={errors.residenceCountry} />
              {age !== null && age >= 13 && age < 18 && (
                <Notice icon={<ShieldCheck />}>
                  <strong>Teen account.</strong> You&apos;ll only meet and message people aged 13–17, your city and age stay private, and adults can&apos;t contact you.
                </Notice>
              )}
              {needsGuardian && policy && (
                <div className="space-y-3 rounded-[16px] border border-line bg-surface/60 p-4">
                  <p className="text-callout text-fg-2">Because you&apos;re under {policy.consentAge}, a parent or guardian has to agree before you can connect with others. We&apos;ll e-mail them a link to read about TOGETHER and decide. Until then you can only browse.</p>
                  <Input label="Parent or guardian e-mail" type="email" value={f.guardianEmail} onChange={(e) => set("guardianEmail", e.target.value)} error={errors.guardianEmail} />
                  <label className="flex items-start gap-3 text-callout">
                    <input type="checkbox" checked={f.guardianConfirmed} onChange={(e) => set("guardianConfirmed", e.target.checked)} className="mt-0.5 size-5 accent-[var(--accent)]" />
                    <span className={cn(errors.guardianConfirmed && "text-danger")}>My parent or guardian knows I&apos;m signing up and will confirm by e-mail.</span>
                  </label>
                </div>
              )}
              <div className="flex gap-3">
                <Button variant="secondary" size="lg" aria-label="Back" onClick={() => setStep(0)}><ArrowLeft className="size-4" /></Button>
                <Button type="submit" size="lg" block loading={!!f.residenceCountry && !policy}>Continue</Button>
              </div>
            </form>
          )}
          {step === 2 && (
            <div className="space-y-4">
              <Consent checked={f.acceptTerms} onChange={(v) => set("acceptTerms", v)} error={errors.acceptTerms}>
                I accept the <Link href="/legal/terms" target="_blank" className="font-semibold text-accent">Terms of Service</Link> and <Link href="/legal/guidelines" target="_blank" className="font-semibold text-accent">Community Guidelines</Link>.
              </Consent>
              <Consent checked={f.acceptPrivacy} onChange={(v) => set("acceptPrivacy", v)} error={errors.acceptPrivacy}>
                I have read the <Link href="/legal/privacy" target="_blank" className="font-semibold text-accent">Privacy Policy</Link> and agree to the processing of my data to run my account.
              </Consent>
              <Consent checked={f.marketing} onChange={(v) => set("marketing", v)}>
                Send me occasional product news by e-mail (optional, unsubscribe anytime).
              </Consent>
              {errors._ && <Notice tone="danger">{errors._}</Notice>}
              <div className="flex gap-3 pt-2">
                <Button variant="secondary" size="lg" aria-label="Back" onClick={() => setStep(1)}><ArrowLeft className="size-4" /></Button>
                <Button size="lg" block loading={busy} onClick={submit}>Create account</Button>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      <p className="mt-8 border-t border-line pt-6 text-center text-callout text-fg-2">
        Already have an account? <Link href="/login" className="font-semibold text-accent hover:underline">Sign in</Link>
      </p>
    </AuthFrame>
  );
}

function Consent({ checked, onChange, children, error }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; error?: string }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-[14px] border p-4 text-callout leading-relaxed transition-colors duration-150", checked ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-accent-soft" : error ? "border-danger bg-danger-soft" : "border-line bg-surface/60 hover:border-line-strong")}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" />
      <span>{children}</span>
    </label>
  );
}
