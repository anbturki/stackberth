import { Boxes, Server } from "lucide-react";
import { headers } from "next/headers";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { type ListAdminWorkloads, listAdminWorkloads } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";

export default async function AdminWorkloadsPage() {
  const reqHeaders = await headers();
  const { data, error } = await listAdminWorkloads({ headers: reqHeaders });
  const rows = Array.isArray(data) ? data : [];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        icon={Server}
        title="Workloads"
        description="Per-organization deployment namespaces on the host clusters, one per project environment."
      />
      <Body error={error} rows={rows} />
    </div>
  );
}

type Row = NonNullable<ListAdminWorkloads>[number];

function Body({
  error,
  rows,
}: {
  error: { status: number | string; value: unknown } | null;
  rows: Row[];
}) {
  if (error) {
    return (
      <p className="text-destructive text-sm">
        failed to load workloads: {extractApiError(error)}
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Boxes}
        title="No workloads yet"
        description="Namespaces appear here once tenants create projects and environments."
      />
    );
  }
  return (
    <div className="bg-card overflow-hidden rounded-md border">
      {rows.map((r) => (
        <div
          key={r.namespace}
          className="border-border/60 flex items-center gap-3 border-b px-3.5 py-2.5 last:border-b-0"
        >
          <div className="bg-secondary text-muted-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-md">
            <Boxes className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-[13px] font-semibold">
              {r.namespace}
            </div>
            <p className="text-muted-foreground mt-0.5 truncate text-[11.5px]">
              {r.orgName} - {r.projectName} / {r.envSlug} - created{" "}
              {formatRelativeTime(r.createdAt)}
            </p>
          </div>
          <span className="text-muted-foreground bg-secondary border-border inline-flex h-[18px] items-center gap-1 rounded-full border px-2 text-[10px] tabular-nums">
            {r.serviceCount} {r.serviceCount === 1 ? "service" : "services"}
          </span>
        </div>
      ))}
    </div>
  );
}
