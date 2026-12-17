import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSession, ipDenied } from "@/server/page-auth";
import { Denied } from "@/components/denied";
import { LoginForm } from "./login-form";
import { LockKeyhole } from "lucide-react";

export const metadata: Metadata = { title: "Sign in" };

const NOTES: Record<string, string> = {
  ended: "Your session ended. Sign in again to continue.",
  signed_out: "You are signed out.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await ipDenied()) return <Denied />;
  const session = await currentSession();
  if (session?.stage === "active") redirect("/");
  const sp = await searchParams;
  const note = Object.keys(NOTES).find((k) => sp[k] !== undefined);
  return (
    <main className="login-page">
      <section className="login-story">
        <div className="login-story-mark"><div className="brand-mark">
          {/* Static SVG: no raster optimization required. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" width="36" height="36" alt="" style={{ borderRadius: 10 }} />
        </div> TOGETHER / CONTROL CENTER</div>
        <h2>Built for people.<br /><span>Run with clarity.</span></h2>
        <p>Your private workspace for a thriving platform. Understand the numbers, support your members, and keep everything moving.</p>
        <div className="login-story-note"><LockKeyhole size={15} /> Independent owner authentication. Every action accountable.</div>
      </section>
      <LoginForm note={note ? NOTES[note] : undefined} />
    </main>
  );
}
