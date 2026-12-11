"use client";

import Link from "next/link";
import { useState } from "react";
import { Mail, MailCheck } from "lucide-react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, Input, Notice } from "@/components/ui/core";
import { api, errorMessage } from "@/lib/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <AuthFrame title="Reset your password" subtitle="We'll e-mail you a link to choose a new one.">
      {sent ? (
        <Notice tone="success" icon={<MailCheck />}>
          If an account exists for <strong>{email}</strong>, a reset link is on its way. It works for one hour.
        </Notice>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api("/api/auth/forgot-password", { body: { email } });
              setSent(true);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Input label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} leading={<Mail />} />
          {error && <Notice tone="danger">{error}</Notice>}
          <Button type="submit" size="lg" block loading={busy}>Send reset link</Button>
        </form>
      )}
      <p className="mt-8 border-t border-line pt-6 text-center text-callout text-fg-2"><Link href="/login" className="font-semibold text-accent hover:underline">Back to sign in</Link></p>
    </AuthFrame>
  );
}
