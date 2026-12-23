import { Skeleton } from "@/components/ui/skeleton";
import { FileViewerSkeleton } from "./file-viewer-skeleton";

const TREE_ROWS = [
  { id: "t1", width: "w-3/5" },
  { id: "t2", width: "w-4/5" },
  { id: "t3", width: "w-2/5" },
  { id: "t4", width: "w-3/4" },
  { id: "t5", width: "w-1/2" },
  { id: "t6", width: "w-2/3" },
  { id: "t7", width: "w-3/5" },
  { id: "t8", width: "w-2/5" },
  { id: "t9", width: "w-4/5" },
  { id: "t10", width: "w-1/2" },
];

export function SourceBrowserSkeleton() {
  return (
    <div className="flex min-h-0 flex-1" aria-hidden>
      <div className="w-64 shrink-0 space-y-2 border-r py-2 pr-3 pl-2">
        {TREE_ROWS.map((row) => (
          <Skeleton key={row.id} className={`h-3.5 ${row.width}`} />
        ))}
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        <FileViewerSkeleton />
      </div>
    </div>
  );
}
