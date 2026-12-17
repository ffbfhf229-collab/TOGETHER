import type { Metadata } from "next";
import { VerificationView } from "./view";

export const metadata: Metadata = { title: "Identity verification" };

export default function VerificationPage() {
  return <VerificationView />;
}
