import { PageBody } from "@/components/shell";
import { Skeleton } from "@/components/ui/core";

/** Shown while a page inside the app loads on the server (navigation stays visible). */
export default function AppLoading() {
  return (
    <PageBody>
      <div role="status" aria-label="Loading" className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
        <Skeleton className="mt-6 h-40 w-full rounded-[24px]" />
        <Skeleton className="h-40 w-full rounded-[24px]" />
      </div>
    </PageBody>
  );
}
