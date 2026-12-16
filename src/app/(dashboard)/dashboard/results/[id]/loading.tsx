import { Skeleton } from "@/components/ui/skeleton";

export default function ResultDetailLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading result">
      <Skeleton className="h-8 w-36" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-48 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    </div>
  );
}
