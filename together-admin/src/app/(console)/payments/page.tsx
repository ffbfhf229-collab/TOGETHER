import type { Metadata } from "next";
import { PaymentsView } from "./view";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage() {
  return <PaymentsView />;
}
