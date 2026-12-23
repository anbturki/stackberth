import {
  APISERVER_REACH_MODE_LABELS,
  type ApiServerReachMode,
  type CapacityAutosizeMode,
  CLUSTER_REACH_MODE,
  CLUSTER_REACH_MODE_LABELS,
  type ClusterReachMode,
  type HostClusterBootstrapState,
} from "@aliturki/stackberth-common/constants";
import type {
  ClusterTier,
  ResolvedNamespacePlan,
  ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { CompactPageHeader } from "@/components/compact-page-header";
import { IdChip } from "@/components/id-chip";
import { AddonsTable } from "@/features/admin-host-clusters/components/addons-table";
import { BootstrapErrorPanel } from "@/features/admin-host-clusters/components/bootstrap-error-panel";
import { BootstrapProgress } from "@/features/admin-host-clusters/components/bootstrap-progress";
import { BootstrapSecretDialogProvider } from "@/features/admin-host-clusters/components/bootstrap-secret-dialog";
import { BootstrapStatePill } from "@/features/admin-host-clusters/components/bootstrap-state-pill";
import { CollapsibleSection } from "@/features/admin-host-clusters/components/collapsible-section";
import { DoctorPanel } from "@/features/admin-host-clusters/components/doctor-panel";
import { HealthBanner } from "@/features/admin-host-clusters/components/health-banner";
import { HealthPanel } from "@/features/admin-host-clusters/components/health-panel";
import { HostClusterActions } from "@/features/admin-host-clusters/components/host-cluster-actions";
import { NodesTable } from "@/features/admin-host-clusters/components/nodes-table";
import { PlanPanel } from "@/features/admin-host-clusters/components/plan-panel";
import { WizardView } from "@/features/admin-host-clusters/components/wizard-view";
import {
  getAdminHostCluster,
  listAdminHostClusterNodes,
} from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";
import { formatRelativeTime } from "@/lib/format";

export default async function AdminHostClusterDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const reqHeaders = await headers();
  const { data, error } = await getAdminHostCluster(id, {
    headers: reqHeaders,
  });

  if (Number(error?.status) === 404) notFound();
  if (error || !data) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <p className="text-destructive text-sm">
          failed to load host cluster: {extractApiError(error)}
        </p>
      </div>
    );
  }

  const state = data.bootstrapState as HostClusterBootstrapState;
  const nodesRes = await listAdminHostClusterNodes(id, { headers: reqHeaders });
  const nodes = nodesRes && !nodesRes.error ? nodesRes.data : [];

  return (
    <BootstrapSecretDialogProvider>
      <div className="mx-auto w-full max-w-4xl space-y-5">
        <CompactPageHeader
          back={{ href: "/admin/host-clusters", label: "Back to hosts" }}
          title={<span className="font-mono">{data.slug}</span>}
          meta={[
            data.displayName,
            `${data.provider}/${data.region}`,
            `created ${formatRelativeTime(data.createdAt)}`,
          ]}
          trailing={
            <div className="flex items-center gap-3">
              <BootstrapStatePill
                id={data.id}
                initialState={state}
                initialKubeconfigAttachedAt={data.kubeconfigAttachedAt ?? null}
              />
              <HostClusterActions
                id={data.id}
                slug={data.slug}
                displayName={data.displayName}
                tenantId={data.tenantId}
                bootstrapState={state}
                reachMode={data.reachMode}
                ingressPublicIps={data.ingressPublicIps}
              />
            </div>
          }
        />

        <CollapsibleSection
          flat
          title="Setup wizard"
          defaultOpen={state !== "active"}
        >
          <WizardView
            hostClusterId={data.id}
            initialCluster={{
              id: data.id,
              slug: data.slug,
              provider: data.provider,
              bootstrapState: data.bootstrapState,
              bootstrapError: data.bootstrapError ?? null,
              apiserverReachMode: data.apiserverReachMode,
              tailscaleTag: data.tailscaleTag,
              kubeconfigAttachedAt: data.kubeconfigAttachedAt ?? null,
            }}
            initialNodes={nodes}
          />
        </CollapsibleSection>

        {data.bootstrapError && (
          <BootstrapErrorPanel
            raw={data.bootstrapError}
            canRetry={state === "failed"}
            clusterId={data.id}
            clusterSlug={data.slug}
          />
        )}

        {state === "active" && <HealthBanner hostClusterId={data.id} />}

        {state === "active" && <HealthPanel hostClusterId={data.id} />}

        {state === "active" && <DoctorPanel hostClusterId={data.id} />}

        {state === "active" && (
          <PlanPanel
            id={data.id}
            displayName={data.displayName}
            tier={data.tier as ClusterTier}
            capacityAutosizeMode={
              data.capacityAutosizeMode as CapacityAutosizeMode
            }
            resourceOverrides={
              (data.resourceOverrides ?? null) as ResourceOverrides | null
            }
            resolvedPlan={data.resolvedPlan as ResolvedNamespacePlan | null}
          />
        )}

        {state === "active" && (
          <section className="bg-card space-y-4 rounded-lg border p-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[14px] font-semibold">Nodes</h2>
              <span className="text-muted-foreground text-[11.5px]">
                {nodes.length} {nodes.length === 1 ? "node" : "nodes"}
              </span>
            </div>
            <NodesTable hostClusterId={data.id} nodes={nodes} />
          </section>
        )}

        {state === "active" && (
          <section className="bg-card space-y-3 rounded-lg border p-4">
            <AddonsTable hostClusterId={data.id} />
          </section>
        )}

        <CollapsibleSection title="Bootstrap & join activity">
          <BootstrapProgress hostClusterId={data.id} />
        </CollapsibleSection>

        <section className="bg-card space-y-3 rounded-lg border p-4">
          <h2 className="text-[14px] font-semibold">Details</h2>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2">
            <Row
              label="Host id"
              value={<IdChip label="host id" value={data.id} />}
            />
            <Row
              label="Tenant id"
              value={<IdChip label="tenant id" value={data.tenantId} />}
            />
            <Row
              label="Slug"
              value={<span className="font-mono">{data.slug}</span>}
            />
            <Row
              label="Node join tag"
              value={<span className="font-mono">{data.tailscaleTag}</span>}
            />
            <Row label="Provider" value={data.provider} />
            <Row label="Region" value={data.region} />
            <Row
              label="Reach mode"
              value={
                CLUSTER_REACH_MODE_LABELS[data.reachMode as ClusterReachMode] ??
                data.reachMode
              }
            />
            <Row
              label="API server reach"
              value={
                APISERVER_REACH_MODE_LABELS[
                  data.apiserverReachMode as ApiServerReachMode
                ] ?? data.apiserverReachMode
              }
            />
            <ReachDetailRow
              reachMode={data.reachMode as ClusterReachMode}
              cfTunnelId={data.cfTunnelId ?? null}
              ingressPublicIps={data.ingressPublicIps ?? []}
            />
            <Row
              label="Kubeconfig attached"
              value={
                data.kubeconfigAttachedAt
                  ? formatRelativeTime(data.kubeconfigAttachedAt)
                  : "not yet"
              }
            />
            <Row
              label="Last updated"
              value={formatRelativeTime(data.updatedAt)}
            />
          </dl>
        </section>
      </div>
    </BootstrapSecretDialogProvider>
  );
}

// tunnel: show the connector target (provisioned) or a "not provisioned" nudge.
// public-ip: show the operator-supplied ingress IPs the wildcard DNS points at.
function ReachDetailRow({
  reachMode,
  cfTunnelId,
  ingressPublicIps,
}: {
  reachMode: ClusterReachMode;
  cfTunnelId: string | null;
  ingressPublicIps: string[];
}) {
  if (reachMode === CLUSTER_REACH_MODE.tunnel) {
    return (
      <Row
        label="Tunnel"
        value={
          cfTunnelId ? (
            <span className="font-mono">{cfTunnelId}.cfargotunnel.com</span>
          ) : (
            <span className="text-muted-foreground">not provisioned</span>
          )
        }
      />
    );
  }
  return (
    <Row
      label="Ingress IPs"
      value={
        ingressPublicIps.length > 0 ? (
          <span className="font-mono">{ingressPublicIps.join(", ")}</span>
        ) : (
          <span className="text-muted-foreground">none set</span>
        )
      }
    />
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-1.5 last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{value}</dd>
    </div>
  );
}
