import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import { ResetForm } from "./form";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <Providers>
      <ResetForm token={token ?? ""} />
    </Providers>
  );
}
