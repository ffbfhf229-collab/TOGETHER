import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { similarQuestions } from "@/server/questions";

/** ?postId= for a question's page, or ?title= while someone writes a new one. */
export const GET = handler({ auth: "member", limit: "search" }, async ({ user, db, query }) => {
  const postId = query.get("postId");
  const title = (query.get("title") ?? "").slice(0, 120);
  const items = await db(async (tx) => {
    const v = viewerOf(user);
    if (postId && /^[0-9a-f-]{36}$/i.test(postId)) {
      const post = await getPost(tx, v, postId);
      return post?.type === "question" && post.title ? similarQuestions(tx, v, post.title, post.id) : [];
    }
    return similarQuestions(tx, v, title);
  });
  return { items };
});
