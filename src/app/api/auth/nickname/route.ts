import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { nicknameSchema } from "@/lib/validation";

export const GET = handler({ auth: "none", limit: "friendSearch" }, async ({ query, user }) => {
  const parsed = nicknameSchema.safeParse(query.get("value") ?? "");
  if (!parsed.success) return { available: false, reason: parsed.error.issues[0]?.message };
  const [row] = await asSystem((tx) => tx`select user_id from public.profiles where lower(nickname) = lower(${parsed.data})`);
  return { available: !row || row.user_id === user?.id };
});
