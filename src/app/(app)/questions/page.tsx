import type { Metadata } from "next";
import { QUESTION_CATEGORY_KEYS } from "@/lib/constants";
import { QuestionsView, type QuestionFilter } from "./view";

export const metadata: Metadata = { title: "Questions" };

const STATUSES: QuestionFilter[] = ["all", "unanswered", "answered", "accepted"];

export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ category?: string; status?: string; q?: string }> }) {
  const { category, status, q } = await searchParams;
  return (
    <QuestionsView
      category={QUESTION_CATEGORY_KEYS.find((k) => k === category) ?? null}
      status={STATUSES.find((s) => s === status) ?? "all"}
      q={(q ?? "").slice(0, 80)}
    />
  );
}
