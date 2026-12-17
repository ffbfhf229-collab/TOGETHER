"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, Input, Notice } from "@/components/ui/core";
import { api, ApiError } from "@/lib/client";
import { PasskeyLoginButton } from "@/components/passkeys";

export function LoginForm({ banned, reset, next = "/home" }: { banned: boolean; reset: boolean; next?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/login", { body: { email, password } });
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't sign in. Try again.");
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Welcome back" subtitle="Sign in to see what your people are up to.">
      {banned && <Notice tone="danger" className="mb-5">This account was closed for violating our Community Guidelines.</Notice>}
      {reset && <Notice tone="success" className="mb-5">Your password was changed. Sign in with the new one.</Notice>}
      <form onSubmit={submit} className="space-y-4">
        <Input label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <Input
          label="Password"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          trailing={
            <button type="button" onClick={() => setShow((s) => !s)} className="flex size-9 items-center justify-center rounded-[10px] text-fg-3 transition-colors hover:text-fg" aria-label={show ? "Hide password" : "Show password"}>
              {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
            </button>
          }
        />
        <div className="flex justify-end">
          <Link href="/forgot-password" className="rounded-[6px] text-caption font-semibold text-accent hover:underline">Forgot password?</Link>
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" size="lg" block loading={busy}>Sign in</Button>
      </form>
      <div className="mt-4">
        <PasskeyLoginButton onDone={() => { router.replace(next); router.refresh(); }} />
      </div>
      <p className="mt-8 text-callout text-fg-2">
        New to TOGETHER? <Link href="/signup" className="font-semibold text-accent hover:underline">Create an account</Link>
      </p>
    </AuthFrame>
  );
}
