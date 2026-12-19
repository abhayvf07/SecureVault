/**
 * SkeletonLoader
 * Theme-aware shimmer placeholders sized cleanly to match real layouts.
 */

const Skeleton = ({ className = '' }) => (
  <div aria-hidden="true" className={`skeleton-shimmer rounded-md ${className}`} />
);

export const FileCardSkeleton = () => (
  <div className="surface-card p-4 animate-fade-in">
    <div className="flex items-center gap-3.5">
      <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
      <div className="flex-1 min-w-0">
        <Skeleton className="h-4 w-2/3 max-w-xs mb-2" />
        <div className="flex gap-3">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
    </div>
  </div>
);

export const FolderSkeleton = () => (
  <div className="space-y-1.5 py-1" aria-hidden="true">
    {[1, 2, 3, 4].map((i) => (
      <div key={i} className="flex items-center gap-3 px-3 py-2.5">
        <Skeleton className="w-4 h-4 rounded shrink-0" />
        <Skeleton className="h-3.5 flex-1" />
        <Skeleton className="w-6 h-4 rounded-full shrink-0" />
      </div>
    ))}
  </div>
);

export const AnalyticsSkeleton = () => (
  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6" aria-hidden="true">
    {[1, 2, 3].map((i) => (
      <div key={i} className="surface-card p-5">
        <div className="flex items-center gap-2.5 mb-4">
          <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <Skeleton className="h-7 w-2/3 mb-2" />
        <Skeleton className="h-3 w-1/2 mb-4" />
        <Skeleton className="h-2 w-full rounded-full" />
      </div>
    ))}
  </div>
);

export const ActivitySkeleton = ({ count = 6 }) => (
  <div className="space-y-2.5" aria-hidden="true">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="surface-card p-4 flex items-center gap-3.5">
        <Skeleton className="w-9 h-9 rounded-xl shrink-0" />
        <div className="flex-1 min-w-0">
          <Skeleton className="h-4 w-1/2 max-w-sm mb-2" />
          <Skeleton className="h-3 w-1/3 max-w-xs" />
        </div>
        <Skeleton className="h-3.5 w-20 shrink-0" />
      </div>
    ))}
  </div>
);

export const AdminUsersSkeleton = ({ count = 4 }) => (
  <div className="space-y-2.5" aria-hidden="true">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="surface-card p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3.5 flex-1 min-w-0">
          <Skeleton className="w-10 h-10 rounded-full shrink-0" />
          <div className="flex-1 min-w-0">
            <Skeleton className="h-4 w-44 mb-2" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-20 rounded-lg" />
          <Skeleton className="h-8 w-20 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

export const SharedFileSkeleton = () => (
  <div className="space-y-5 py-2" aria-hidden="true">
    <div className="surface-secondary p-4 flex items-center gap-4">
      <Skeleton className="w-12 h-12 rounded-xl shrink-0" />
      <div className="flex-1 min-w-0">
        <Skeleton className="h-4 w-2/3 mb-2" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
    <Skeleton className="h-10 w-full rounded-xl" />
  </div>
);

export const FileListSkeleton = ({ count = 4 }) => (
  <div className="grid gap-3" aria-hidden="true">
    {Array.from({ length: count }).map((_, i) => (
      <FileCardSkeleton key={i} />
    ))}
  </div>
);

export default Skeleton;
