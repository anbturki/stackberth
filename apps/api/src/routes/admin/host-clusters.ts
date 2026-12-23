import {
  type HostClusterAddonKind,
  requiredHostClusterAddons,
  VISIBLE_HOST_CLUSTER_ADDONS,
} from "@aliturki/stackberth-common/constants";
import {
  attachKubeconfigInputSchema,
  createHostClusterInputSchema,
  hostClusterDeleteReportSchema,
  installAddonInputSchema,
  updateHostClusterInputSchema,
} from "@aliturki/stackberth-common/schemas";
import {
  clusterBootstrapEventsRepository,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { Elysia } from "elysia";
import * as z from "zod";
import { errorMessage, NotFoundError } from "../../lib/errors";
import {
  serializeHostCluster,
  serializeHostClusterAddon,
} from "../../lib/serialize";
import { adminPlugin } from "../../plugins/admin.plugin";
import { ADDON_CATALOG, ADDON_SUPPORTED_KINDS } from "../../services/addons";
import { reconcileCapacityForHostCluster } from "../../services/capacity/reconciler.service";
import { clusterNodeService } from "../../services/cluster-node.service";
import { hostClusterService } from "../../services/host-cluster.service";
import { hostClusterAddonService } from "../../services/host-cluster-addon.service";
import { hostClusterDoctorService } from "../../services/host-cluster-doctor.service";
import { hostClusterHealthService } from "../../services/host-cluster-health.service";
import { reconcileHostCluster } from "../../services/pull-secret-reconciler.service";

export const adminHostClustersRoute = new Elysia({
  prefix: "/api/admin/host-clusters",
  tags: ["admin"],
})
  .use(adminPlugin)
  .get(
    "/",
    async () => {
      const rows = await hostClusterService.listAll();
      return rows.map(serializeHostCluster);
    },
    {
      requirePlatformAdmin: true,
      detail: {
        summary: "List all host clusters across tenants",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id",
    async ({ params }) =>
      serializeHostCluster(await hostClusterService.getById(params.id)),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary: "Get a host cluster by id",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/",
    async ({ body }) =>
      serializeHostCluster(await hostClusterService.create(body)),
    {
      requirePlatformAdmin: true,
      body: createHostClusterInputSchema,
      detail: {
        summary:
          "Create a host cluster row in 'pending' state. Tailscale OAuth bootstrap is a separate step: POST /:id/bootstrap",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/nodes",
    async ({ params }) => clusterNodeService.listForHostCluster(params.id),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "List cluster_node rows for a host cluster (server + agents); lazy-backfills the server row on first call for clusters bootstrapped before cluster_node existed.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/events",
    async ({ params }) => {
      await hostClusterService.getById(params.id);
      const rows = await clusterBootstrapEventsRepository.listByHostCluster(
        params.id,
      );
      return rows.map((r) => ({
        id: r.id,
        deviceCode: r.deviceCode,
        requestedRole: r.requestedRole,
        stage: r.stage,
        status: r.status,
        message: r.message,
        durationMs: r.durationMs,
        occurredAt: r.occurredAt.toISOString(),
      }));
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Ordered install-progress events written by install.sh during cluster bootstrap.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/bootstrap",
    async ({ params }) => {
      const { row, tailscaleOauthClientSecret } =
        await hostClusterService.bootstrap(params.id);
      return {
        ...serializeHostCluster(row),
        tailscaleOauthClientSecret,
      };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Run Tailscale OAuth issuance + ACL patch for a host cluster. Applies to 'pending' (first connect) and 'failed' (retry). Secret returned ONCE.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/join-key",
    async ({ params }) => hostClusterService.issueJoinKey(params.id),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Issue a fresh single-use Tailscale join key for this cluster's tag. Nothing is stored - the key expires in 30 minutes and is returned ONCE, so re-call to reveal another.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/kubeconfig",
    async ({ params, body }) =>
      serializeHostCluster(
        await hostClusterService.attachKubeconfig(params.id, body),
      ),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      body: attachKubeconfigInputSchema,
      detail: {
        summary: "Attach a kubeconfig to a host cluster (stored encrypted)",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .patch(
    "/:id",
    async ({ params, body }) =>
      serializeHostCluster(await hostClusterService.update(params.id, body)),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      body: updateHostClusterInputSchema,
      detail: {
        summary:
          "Update a host cluster: displayName, reach, tenant, and the metering plan (tier + resourceOverrides - the tenant's live per-namespace quota). Slug is immutable.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id",
    async ({ params }) => {
      return hostClusterService.softDelete(params.id);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      response: { 200: hostClusterDeleteReportSchema },
      detail: {
        summary:
          "Soft-delete a host cluster + report per-step cleanup outcomes",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id/nodes/:nodeId",
    async ({ params }) => {
      await clusterNodeService.deleteForHostCluster(params.id, params.nodeId);
      return { ok: true };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string(), nodeId: z.string() }),
      detail: {
        summary:
          "Delete a cluster_node row. Best-effort `kubectl delete node` against the cluster, then DB soft-delete. Refuses the server-role row.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/health",
    async ({ params }) => hostClusterHealthService.getLiveHealth(params.id),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Live cluster health: apiserver reachable, nodes Ready, Cilium pods Ready. Cached 15s server-side.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/doctor",
    async ({ params }) => hostClusterDoctorService.diagnose(params.id),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Diagnose a host cluster: platform config preflight (app-DNS, registry storage) + live health + required-addon presence. Read-only; each check carries a remediation hint.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/doctor/remediate",
    async ({ params }) => hostClusterDoctorService.remediate(params.id),
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Apply the console-actionable fixes (reinstall missing required addons, resync the app-DNS wildcard), then re-diagnose. Idempotent. Config-secret gaps stay advisory (need a platform config change + roll).",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/reconcile-capacity",
    async ({ params, body }) => {
      const row = await hostClusterService.getById(params.id);
      return reconcileCapacityForHostCluster(row, { dryRun: body.dryRun });
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      body: z.object({ dryRun: z.boolean().default(true) }),
      detail: {
        summary:
          "KRR-scan a host cluster and propose right-sized CPU requests / memory limits. dryRun=true returns the plan; dryRun=false persists + in-place resizes running pods (no restart). Admin.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/addons",
    async ({ params }) => {
      const cluster = await hostClusterService.getById(params.id);
      const rows = await hostClusterAddonService.list(params.id);
      const visible = new Set<HostClusterAddonKind>(
        VISIBLE_HOST_CLUSTER_ADDONS,
      );
      // Required addons are auto-installed and locked (no manual uninstall); the
      // UI reads isRequired to hide the uninstall action.
      const required = new Set<HostClusterAddonKind>(
        requiredHostClusterAddons(cluster.registryMode),
      );
      return {
        rows: rows.map((r) => ({
          ...serializeHostClusterAddon(r),
          isRequired: required.has(r.kind as HostClusterAddonKind),
        })),
        supportedKinds: ADDON_SUPPORTED_KINDS.filter((k) => visible.has(k)),
        catalog: ADDON_CATALOG.filter((c) => visible.has(c.kind)),
      };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "List addons installed on a host cluster. Each GET refreshes in-flight installs from the install Job's status.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/addons/install-recommended",
    async ({ params }) => {
      const { installed, skipped } =
        await hostClusterAddonService.installRecommended(params.id);
      return {
        installed: installed.map(serializeHostClusterAddon),
        skipped,
      };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Install every addon in RECOMMENDED_NO_INPUT_ADDONS that isn't already installed (longhorn, kube-prometheus-stack). One-click bringup helper.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/addons/install-required",
    async ({ params }) => {
      const { installed, skipped } =
        await hostClusterAddonService.installRequired(params.id);
      return {
        installed: installed.map(serializeHostClusterAddon),
        skipped,
      };
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      detail: {
        summary:
          "Install every required component for this cluster (cert-manager, metrics-server, cloudnative-pg, and zot when it hosts its own registry) with platform defaults. Idempotent. Auto-runs on host activation; this endpoint reconciles a cluster that activated before a component became required.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .post(
    "/:id/addons",
    async ({ params, body }) => {
      const row = await hostClusterAddonService.install({
        hostClusterId: params.id,
        body,
      });
      return serializeHostClusterAddon(row);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      body: installAddonInputSchema,
      detail: {
        summary:
          "Install an addon on a host cluster via a Helm-render+SSA Job in the target cluster. Returns the row in state=installing.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .delete(
    "/:id/addons/:addonId",
    async ({ params }) => {
      const row = await hostClusterAddonService.uninstall(
        params.id,
        params.addonId,
      );
      return serializeHostClusterAddon(row);
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string(), addonId: z.string() }),
      detail: {
        summary:
          "Uninstall an addon: applies a Job that deletes by app.kubernetes.io/instance label, then soft-deletes the row on Job success.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  .get(
    "/:id/addons/:addonId/events",
    async ({ params }) => {
      const rows = await hostClusterAddonService.listEvents(
        params.id,
        params.addonId,
      );
      return rows.map((r) => ({
        id: r.id,
        stage: r.stage,
        status: r.status,
        message: r.message,
        durationMs: r.durationMs,
        occurredAt: r.occurredAt.toISOString(),
      }));
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string(), addonId: z.string() }),
      detail: {
        summary:
          "Stage events for an addon install/uninstall, parsed from the Helm Job pod's logs. Each GET refreshes from logs while in-flight.",
        security: [{ bearerAuth: [] }],
      },
    },
  )
  // Force-refresh the registry pull Secret across every managed namespace on
  // the cluster. The periodic reconciler runs every 30 min; this short-circuits
  // it after a key rotation or a fresh deploy.
  .post(
    "/:id/refresh-pull-secret",
    async ({ params }) => {
      const row = await hostClustersRepository.getById(params.id);
      if (!row) throw new NotFoundError("Host cluster");
      try {
        await reconcileHostCluster(row);
        return { ok: true, hostClusterId: row.id };
      } catch (err) {
        return { ok: false, hostClusterId: row.id, error: errorMessage(err) };
      }
    },
    {
      requirePlatformAdmin: true,
      params: z.object({ id: z.string() }),
      response: {
        200: z.union([
          z.object({ ok: z.literal(true), hostClusterId: z.string() }),
          z.object({
            ok: z.literal(false),
            hostClusterId: z.string(),
            error: z.string(),
          }),
        ]),
      },
      detail: {
        summary: "Force pull-secret reconcile across a host cluster (admin).",
        security: [{ bearerAuth: [] }],
      },
    },
  );
