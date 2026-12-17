import { SkeletonRows, SkeletonStats } from "@/components/ui";

/** Shown while the next console page is prepared on the server (navigation keeps the shell in place). */
export default function Loading() {
  return (
    <div className="stack page-loading" style={{ gap: 18 }} aria-busy="true" aria-label="Loading page">
      <SkeletonStats />
      <div className="grid grid-main">
        <div className="card">
          <SkeletonRows rows={8} />
        </div>
        <div className="card">
          <SkeletonRows rows={8} />
        </div>
      </div>
    </div>
  );
}
