import { Skeleton } from "@/components/ui/skeleton";

const PLACEHOLDER_ROWS = [0, 1, 2, 3];

export function EnvVarsTableSkeleton() {
  return (
    <div className="env-table" aria-hidden>
      {PLACEHOLDER_ROWS.map((row) => (
        <div key={row} className="env-row">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-full max-w-md" />
          <Skeleton className="h-4 w-8" />
        </div>
      ))}
    </div>
  );
}
