import type { Metadata } from "next";
import { ModerationView } from "./view";

export const metadata: Metadata = { title: "Bans & Moderation" };

export default function ModerationPage() {
  return <ModerationView />;
}
