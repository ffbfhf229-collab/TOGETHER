import type { Metadata } from "next";
import { LoginForm } from "./form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to TOGETHER to see your friends, messages, clubs and communities.",
  alternates: { canonical: "/login" },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ banned?: string; reset?: string; next?: string }> }) {
  const sp = await searchParams;
  // Only a path on this site: never "//evil.example" or "https://…" (open redirect).
  const next = sp.next && /^\/(?![/\\])[\w\-./?=&%]*$/.test(sp.next) ? sp.next : "/home";
  return <LoginForm banned={sp.banned === "1"} reset={sp.reset === "1"} next={next} />;
}
