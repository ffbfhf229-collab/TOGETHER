import type { Metadata } from "next";
import { PlatformView } from "./view";

export const metadata: Metadata = { title: "Platform Control" };

export default function PlatformPage() {
  return <PlatformView />;
}
