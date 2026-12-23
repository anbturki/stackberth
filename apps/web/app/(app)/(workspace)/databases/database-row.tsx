import {
  MANAGED_SERVICE_STATUS,
  type ManagedServiceStatus,
} from "@aliturki/stackberth-common/schemas";
import Link from "next/link";
import { type DotTone, StatusDot } from "@/components/common/status-dot";
import { formatRelativeTime } from "@/lib/format";
import { RESOURCE_KIND_META } from "@/lib/resource-kinds";
import { ProjectChip } from "../project-chip";
import type { DatabaseListItem } from "./databases-list";

function tone(status: ManagedServiceStatus): DotTone {
  if (status === MANAGED_SERVICE_STATUS.HEALTHY) return "ok";
  if (status === MANAGED_SERVICE_STATUS.FAILED) return "err";
  return "warn";
}

export function DatabaseRow({ database }: { database: DatabaseListItem }) {
  const meta = RESOURCE_KIND_META[database.kind];
  const Icon = meta.icon;
  return (
    <div className="hover:bg-accent relative flex items-center gap-4 border-b px-4 py-3 transition-colors last:border-b-0">
      <span className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-md border">
        <Icon className="size-4" />
      </span>
      <div className="w-48 min-w-0 shrink-0">
        <Link
          href={`/databases/${database.id}`}
          className="block truncate text-[13.5px] font-semibold after:absolute after:inset-0"
        >
          {database.displayName}
        </Link>
        <div className="text-muted-foreground truncate font-mono text-[11px]">
          {database.slug}
        </div>
      </div>
      <div className="text-muted-foreground min-w-0 flex-1 text-[11.5px]">
        {meta.label}
      </div>
      <ProjectChip
        slug={database.projectSlug}
        displayName={database.projectDisplayName}
      />
      <div className="flex shrink-0 items-center gap-1.5">
        <StatusDot tone={tone(database.status)} />
        <span className="text-muted-foreground text-[11.5px]">
          {database.status}
        </span>
      </div>
      <span className="text-muted-foreground w-24 shrink-0 text-right text-[11px] whitespace-nowrap">
        {formatRelativeTime(database.createdAt)}
      </span>
    </div>
  );
}
