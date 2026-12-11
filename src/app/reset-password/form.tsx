"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Lock } from "lucide-react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, Input, Notice } from "@/components/ui/core";
import { api, ApiError, errorMessage } from "@/lib/client";

export function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!token) {
    return (
      <AuthFrame title="Link incomplete">
        <Notice tone="danger">This reset link is missing its code. Open the link from the e-mail again, or request a new one.</Notice>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Choose a new password" subtitle="You'll be signed out on all other devices.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (password !== confirm) return setError("The passwords don't match.");
          setBusy(true);
          setError(null);
          try {
            await api("/api/auth/reset-password", { body: { token, password } });
            router.replace("/login?reset=1");
          } catch (err) {
            setError(err instanceof ApiError && err.fields?.password ? err.fields.password : errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} leading={<Lock />} hint="At least 8 characters with a letter and a number" />
        <Input label="Repeat password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} leading={<Lock />} />
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" size="lg" block loading={busy}>Save password</Button>
      </form>
    </AuthFrame>
  );
}
