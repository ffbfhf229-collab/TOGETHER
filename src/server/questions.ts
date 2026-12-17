import "server-only";
import type { Tx } from "./db";
import { selectPosts, type Viewer } from "./posts";
import { QUESTION_CATEGORY_KEYS, type QuestionCategory } from "@/lib/constants";
import type { Post } from "@/lib/types";

export type QuestionStatus = "all" | "unanswered" | "answered" | "accepted";
export type QuestionQuery = { q?: string; category?: QuestionCategory; status?: QuestionStatus; lang?: string; offset: number; limit: number };

export const isQuestionCategory = (v: unknown): v is QuestionCategory => QUESTION_CATEGORY_KEYS.includes(v as QuestionCategory);
const like = (s: string) => `%${s.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;

/** Questions people can see, newest first, narrowed by subject, answers, the asker's language and words. */
export async function listQuestions(tx: Tx, v: Viewer, o: QuestionQuery): Promise<Post[]> {
  const parts = [
    tx`p.type = 'question' and p.status = 'active'`,
    o.category && tx`and coalesce(p.question_category, 'other') = ${o.category}`,
    o.status === "unanswered" && tx`and p.comment_count = 0`,
    o.status === "answered" && tx`and p.comment_count > 0`,
    o.status === "accepted" && tx`and p.accepted_comment_id is not null`,
    o.lang && tx`and ${o.lang} = any(pr.languages)`,
    o.q && tx`and (lower(p.title) like ${like(o.q)} or lower(p.body) like ${like(o.q)})`,
  ].filter((x) => x !== false && x !== undefined && x !== "");
  const where = parts.reduce((all, part) => tx`${all} ${part}`);
  return selectPosts(tx, v, { where, orderBy: tx`p.created_at desc`, limit: o.limit, offset: o.offset });
}

/**
 * Questions whose titles read alike (trigram similarity), so people find an
 * existing answer. They are only shown side by side, never merged.
 */
export async function similarQuestions(tx: Tx, v: Viewer, title: string, exceptId?: string): Promise<Post[]> {
  const t = title.trim().toLowerCase().slice(0, 120);
  if (t.length < 5) return [];
  return selectPosts(tx, v, {
    where: tx`p.type = 'question' and p.status = 'active' and ${exceptId ? tx`p.id <> ${exceptId}` : tx`true`}
              and similarity(lower(p.title), ${t}) > 0.18`,
    orderBy: tx`similarity(lower(p.title), ${t}) desc, p.comment_count desc`,
    limit: 5,
  });
}
