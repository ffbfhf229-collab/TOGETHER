import type { Metadata } from "next";
import { ACTIVITY_CATEGORIES, POST_TYPES, type PostType } from "@/lib/constants";
import { Editor } from "./editor";

export const metadata: Metadata = { title: "Create" };

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ type?: string; community?: string; club?: string; category?: string }> }) {
  const sp = await searchParams;
  const type = sp.type && sp.type in POST_TYPES ? (sp.type as PostType) : null;
  const category = ACTIVITY_CATEGORIES.find((c) => c.id === sp.category) ?? null;
  return <Editor initialType={type} communityId={sp.community ?? null} clubId={sp.club ?? null} initialCategory={category} />;
}
