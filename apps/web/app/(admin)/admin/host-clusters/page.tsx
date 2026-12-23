import type { HostClusterBootstrapState } from "@aliturki/stackberth-common/constants";
import { ChevronRight, HardDrive } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { EmptyState } from "@/components/page/empty-state";
import { PageHeader } from "@/components/page/page-header";
import { BootstrapStatePill } from "@/features/admin-host-clusters/components/bootstrap-state-pill";
import {
  type ListAdminHostClusters,
  listAdminHostClusters,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";
import { NewHostClusterButton } from "./new-host-cluster-button";

export default async function AdminHostClustersPage() {
  const reqHeaders = await headers();
  const { data, error } = await listAdminHostClusters({ headers: reqHeaders });
  const rows = Array.isArray(data) ? data : [];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        icon={HardDrive}
        title="Hosts"
        description="Physical K3s installs (one per machine). Owned by a tenant; each joins the tailnet via its own OAuth bootstrap client. Tenant workloads deploy into namespaces on these."
        actions={<NewHostClusterButton />}
      />
      <Body error={error} rows={rows} />
    </div>
  );
}

type Row = NonNullable<ListAdminHostClusters>[number];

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
        failed to load host clusters: {extractApiError(error)}
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={HardDrive}
        title="No hosts yet"
        description="Create one to start provisioning a K3s install."
      />
    );
  }
  return (
    <div className="bg-card overflow-hidden rounded-lg border">
      {rows.map((r) => (
        <Link
          key={r.id}
          href={`/admin/host-clusters/${r.id}`}
          className="border-border/60 hover:bg-accent/40 flex items-center gap-3 border-b px-3.5 py-2.5 transition-colors last:border-b-0"
        >
          <div className="bg-secondary text-muted-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-md">
            <HardDrive className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <span className="truncate font-mono">{r.slug}</span>
              <BootstrapStatePill
                id={r.id}
                initialState={r.bootstrapState as HostClusterBootstrapState}
                initialKubeconfigAttachedAt={r.kubeconfigAttachedAt ?? null}
              />
            </div>
            <p className="text-muted-foreground mt-0.5 truncate text-[11.5px]">
              {r.displayName} - {r.provider}/{r.region} - created{" "}
              {formatRelativeTime(r.createdAt)}
            </p>
          </div>
          <ChevronRight className="text-muted-foreground h-4 w-4 shrink-0" />
        </Link>
      ))}
    </div>
  );
}
