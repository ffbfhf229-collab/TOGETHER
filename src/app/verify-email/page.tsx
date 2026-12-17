import type { Metadata } from "next";
import { getSessionUser } from "@/server/auth";
import { mailConfigured } from "@/server/mail";
import { Providers } from "@/components/providers";
import { VerifyEmailView } from "./view";
import { firebaseEnabled } from '@/server/firebase';

export const metadata: Metadata = { title: "Verify your e-mail" };

/**
 * Two ways in: the "VERIFY MY EMAIL" link (?token=…, works signed in or out)
 * and, for the signed-in member, the 6-digit code from the same e-mail.
 */
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string; sent?: string }> }) {
  const { token, sent } = await searchParams;
  const user = await getSessionUser();
  return (
    <Providers>
      <VerifyEmailView
        token={token ?? ""}
        justSent={sent === "1"}
        me={user ? { email: user.email, verified: user.emailVerified, onboarded: user.onboarded } : null}
        mailConfigured={firebaseEnabled() || mailConfigured()}
        firebase={firebaseEnabled()}
      />
    </Providers>
  );
}
