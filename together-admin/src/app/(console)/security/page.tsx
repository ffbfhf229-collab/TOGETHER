import type { Metadata } from "next";
import { SecurityView } from "./view";

export const metadata: Metadata = { title: "Security & Audit Logs" };

export default function SecurityPage() {
  return <SecurityView />;
}
