import { Skeleton } from "@/components/ui/skeleton";

const CODE_LINES = [
  { id: "l1", width: "w-3/4" },
  { id: "l2", width: "w-11/12" },
  { id: "l3", width: "w-1/2" },
  { id: "l4", width: "w-2/3" },
  { id: "l5", width: "w-2/5" },
  { id: "l6", width: "w-4/5" },
  { id: "l7", width: "w-3/5" },
  { id: "l8", width: "w-1/2" },
  { id: "l9", width: "w-5/6" },
  { id: "l10", width: "w-1/2" },
  { id: "l11", width: "w-2/3" },
  { id: "l12", width: "w-2/5" },
];

export function FileViewerSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col" aria-hidden>
      <div className="flex h-9 shrink-0 items-center border-b px-3">
        <Skeleton className="h-3.5 w-48" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        {CODE_LINES.map((line) => (
          <Skeleton key={line.id} className={`h-3 ${line.width}`} />
        ))}
      </div>
    </div>
  );
}
