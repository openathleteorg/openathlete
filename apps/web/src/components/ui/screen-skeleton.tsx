import { Skeleton } from './skeleton';

/**
 * A screen on its way, in the shape most of them take. It fades in late: a
 * screen already loaded never shows it.
 */
export function ScreenSkeleton() {
  return (
    <div
      aria-busy
      className="animate-in fade-in fill-mode-both flex flex-1 flex-col gap-4 p-4 delay-200 duration-300 md:p-8"
    >
      <Skeleton className="h-40 rounded-2xl" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
      <Skeleton className="h-16 rounded-2xl" />
      <Skeleton className="h-16 rounded-2xl" />
      <Skeleton className="h-16 rounded-2xl" />
    </div>
  );
}
