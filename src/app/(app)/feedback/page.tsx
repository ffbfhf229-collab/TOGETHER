import type { Metadata } from "next";
import { FEEDBACK_CATEGORY_KEYS } from "@/lib/feedback";
import { FeedbackView } from "./view";

export const metadata: Metadata = { title: "Feedback Center" };

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ about?: string; from?: string }> }) {
  const { about, from } = await searchParams;
  return <FeedbackView about={FEEDBACK_CATEGORY_KEYS.find((c) => c === about) ?? null} from={from?.startsWith("/") ? from.slice(0, 200) : ""} />;
}
