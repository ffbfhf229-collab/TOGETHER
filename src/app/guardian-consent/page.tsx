import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import { GuardianConsentView } from "./view";

export const metadata: Metadata = { title: "Parental consent", robots: { index: false, follow: false } };

export default async function GuardianConsentPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <Providers>
      <GuardianConsentView token={token ?? ""} />
    </Providers>
  );
}
