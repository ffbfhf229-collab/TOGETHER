import { handler } from "@/server/api";
import { viewerOf } from "@/server/posts";
import { isQuestionCategory, listQuestions, type QuestionStatus } from "@/server/questions";
import { LANGUAGE_CODE_SET } from "@/lib/geo";

const PAGE = 12;
const STATUSES: QuestionStatus[] = ["all", "unanswered", "answered", "accepted"];

export const GET = handler({ auth: "member", limit: "search" }, async ({ user, db, query }) => {
  const category = query.get("category");
  const status = query.get("status") as QuestionStatus | null;
  const lang = query.get("lang");
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  const offset = Math.max(0, Math.min(2000, Number(query.get("offset") ?? 0) || 0));
  const items = await db((tx) => listQuestions(tx, viewerOf(user), {
    q: q || undefined,
    category: isQuestionCategory(category) ? category : undefined,
    status: status && STATUSES.includes(status) ? status : "all",
    lang: lang && LANGUAGE_CODE_SET.has(lang) ? lang : undefined,
    offset,
    limit: PAGE + 1,
  }));
  return { items: items.slice(0, PAGE), nextOffset: items.length > PAGE ? offset + PAGE : null };
});
