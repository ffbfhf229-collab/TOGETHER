import { NotFoundView } from "@/components/error-view";

/** Shown inside the app (navigation stays) when a profile, post, club… doesn't exist. */
export default function AppNotFound() {
  return <NotFoundView className="py-20" />;
}
