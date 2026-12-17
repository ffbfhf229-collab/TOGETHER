import type { Metadata } from "next";
import { ReleasesView } from "./view";

export const metadata: Metadata = { title: "Updates & Releases" };

export default function ReleasesPage() {
  return <ReleasesView />;
}
