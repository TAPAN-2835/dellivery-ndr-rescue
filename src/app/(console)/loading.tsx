import { Skeleton } from "@/components/ui/primitives";
import { Card } from "@/components/ui/card";

export default function ConsoleLoading() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-36" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="p-5 space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3 w-36" />
          </Card>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5 space-y-3 lg:col-span-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-56 w-full" />
        </Card>
        <Card className="p-5 space-y-3">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-56 w-full" />
        </Card>
      </div>
    </div>
  );
}
