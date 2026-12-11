import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { Providers } from "@/components/providers";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (user && user.status !== "banned") redirect(user.onboarded ? "/home" : "/onboarding");
  return <Providers>{children}</Providers>;
}
