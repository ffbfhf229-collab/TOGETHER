import type { Metadata } from "next";
import { SignupForm } from "./form";

export const metadata: Metadata = {
  title: "Create your free account",
  description: "Join TOGETHER for free from age 13 and find friends, teammates, clubs and communities that share your interests.",
  alternates: { canonical: "/signup" },
};

export default function SignupPage() {
  return <SignupForm />;
}
