import type { Metadata } from "next";
import { PostView } from "./view";

export const metadata: Metadata = { title: "Post" };

export default async function PostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ promotion?: string; session_id?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  return <PostView id={id} promotion={sp.promotion ?? null} sessionId={sp.session_id ?? null} />;
}
