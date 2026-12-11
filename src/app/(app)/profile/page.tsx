import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";

/** "/profile" is the member's own public profile (the layout already requires a session). */
export default async function MyProfilePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/profile");
  redirect(`/u/${encodeURIComponent(user.nickname)}`);
}
