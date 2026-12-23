import { auth } from "@aliturki/stackberth-auth";
import { loadConfig } from "@aliturki/stackberth-common/config";
import cors from "@elysiajs/cors";
import { Elysia } from "elysia";

// Validate env at boot: BETTER_AUTH_SECRET >=32 chars,
// STACKBERTH_CREDENTIALS_ENC_KEY >=40 chars, etc.
loadConfig();

import { platformConfigChecks } from "./lib/platform-config-preflight";
import { errorPlugin } from "./plugins/error.plugin";
import openapiPlugin from "./plugins/openapi";
import { adminClustersRoute } from "./routes/admin/clusters";
import { adminDeviceAuthRoute } from "./routes/admin/device-auth";
import { adminGithubRoute } from "./routes/admin/github";
import { adminHostClustersRoute } from "./routes/admin/host-clusters";
import { adminSpendCapsRoute } from "./routes/admin/spend-caps";
import { adminTenantsRoute } from "./routes/admin/tenants";
import { adminWorkloadsRoute } from "./routes/admin/workloads";
import { buildsRoute } from "./routes/builds";
import { clusterBootstrapRoute } from "./routes/cluster-bootstrap";
import { clustersRoute } from "./routes/clusters";
import { credentialsRoute } from "./routes/credentials";
import { environmentEnvVarsRoute } from "./routes/environment-env-vars";
import { githubRoute } from "./routes/github";
import { managedServicesRoute } from "./routes/managed-services";
import { mcpRoute } from "./routes/mcp";
import { mcpConsentRoute, mcpWorkspaceRoute } from "./routes/mcp-workspace";
import { projectEnvVarsRoute } from "./routes/project-env-vars";
import { projectsRoute } from "./routes/projects";
import { registryRoute } from "./routes/registry";
import { servicesRoute } from "./routes/services";
import { sourceUploadsRoute } from "./routes/source-uploads";
import { templateInstancesRoute } from "./routes/template-instances";
import { templatesRoute } from "./routes/templates";
import { tenantsRoute } from "./routes/tenants";
import { workspaceRoute } from "./routes/workspace";
import { workspacesRoute } from "./routes/workspaces";
import { startBuildOrchestrator } from "./services/build-orchestrator.service";
import { startCapacityAutosizeTick } from "./services/capacity/reconciler.service";
import { startClusterNodeStatusInformers } from "./services/cluster-node-status-informer.service";
import { startCoreAddonReconciler } from "./services/core-addon-reconciler.service";
import { startDeployStatusInformers } from "./services/deploy-status-informer.service";
import { startDurableRunner } from "./services/durable/runner";
import { startManagedServiceStatusInformer } from "./services/managed-service-status-informer.service";
import { startPipelineListener } from "./services/pipeline-events.service";
import { startPullSecretReconciler } from "./services/pull-secret-reconciler.service";
import { startServiceCustomDomainStatusReconciler } from "./services/service-custom-domain-status.reconciler";
import { startServiceEnvListener } from "./services/service-env-listener.service";
import { startSourceArchiveGcSweep } from "./services/source-archive-gc.service";
import { startTemplateInstanceStatusInformers } from "./services/template-instance-status-informer.service";
import { startTenantListener } from "./services/tenant-listener.service";
// Import for side-effect (handlers self-register on the webhook
// dispatch registry). Must land before the first webhook arrives.
import "./services/github-handlers";

// Background informers, listeners, and pollers (K8s Watches, GitHub/Tailscale
// fetches with AbortSignal.timeout) are best-effort and self-reconnect. A
// transient external timeout - e.g. an unreachable tenant apiserver over the
// tailnet - must never terminate the API that serves every other tenant.
// Request-path failures still flow through errorPlugin; these handlers are the
// last-resort backstop for detached async work so one rejection can't take the
// process down. Logged so the timing-out dependency stays visible to SREs.
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err);
});

const port = Number(process.env.PORT ?? 3601);
const corsOrigin = (process.env.CORS_ORIGIN ?? "http://localhost:3600")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const app = new Elysia()
  .use(errorPlugin)
  .use(
    cors({
      origin: corsOrigin,
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "Cookie"],
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  )
  .use(openapiPlugin)
  .get("/health", () => ({ ok: true }), {
    detail: { summary: "Liveness probe", tags: ["health"] },
  })
  .all("/api/auth/*", ({ request }) => auth.handler(request), {
    detail: { hide: true },
  })
  .use(credentialsRoute)
  .use(clustersRoute)
  .use(workspaceRoute)
  .use(workspacesRoute)
  .use(projectsRoute)
  .use(projectEnvVarsRoute)
  .use(environmentEnvVarsRoute)
  .use(servicesRoute)
  .use(sourceUploadsRoute)
  .use(tenantsRoute)
  .use(managedServicesRoute)
  .use(mcpRoute)
  .use(mcpConsentRoute)
  .use(mcpWorkspaceRoute)
  .use(templateInstancesRoute)
  .use(templatesRoute)
  .use(githubRoute)
  .use(adminClustersRoute)
  .use(adminWorkloadsRoute)
  .use(adminDeviceAuthRoute)
  .use(adminGithubRoute)
  .use(adminHostClustersRoute)
  .use(adminSpendCapsRoute)
  .use(adminTenantsRoute)
  .use(buildsRoute)
  .use(clusterBootstrapRoute)
  .use(registryRoute)
  .listen(port, ({ hostname, port }) => {
    printBanner(hostname, port);
    logConfigPreflight();
    // Kick the build worker. Singleton via PG advisory lock so
    // multi-replica deployments are safe; no-op tick when not leader.
    startBuildOrchestrator();
    // Subscribe to PostgreSQL LISTEN so pipeline state notifies
    // from any replica fan out to local SSE subscribers.
    startPipelineListener();
    // B12.1: subscribe to env-var change notifies. Dispatches a deploy
    // or build per the service's envChangeStrategy.
    startServiceEnvListener();
    // Drops tenant rows from each replica's host->tenant cache on admin edits.
    startTenantListener();
    // Provision pull Secrets in every READY tenant vCluster so
    // kubelet can pull from registry.example.com (zot bearer-required).
    startPullSecretReconciler();
    // Long-lived K8s Watch per vCluster; promotes service_deploy
    // SYNCING -> HEALTHY/FAILED on Deployment readiness events. No poll.
    startDeployStatusInformers();
    // Host-side Watch on CNPG Cluster CRs; promotes
    // managed_service.status off the operator's reconciliation phase.
    startManagedServiceStatusInformer();
    startTemplateInstanceStatusInformers();
    // Multi-node S6: long-lived K8s Watch on v1.Node per active host
    // cluster; flips cluster_node.joinState ready/notReady and updates
    // lastSeenAt/k3sNodeName from the live cluster.
    startClusterNodeStatusInformers();
    // Boot backstop that re-runs installRequired across active clusters, so a
    // required addon that missed its one-shot handback install (transient failure /
    // restart mid-window) self-heals instead of waiting for a manual retry.
    startCoreAddonReconciler();
    // Gated per-cluster KRR right-sizing tick. Skips every cluster
    // unless its capacityAutosizeMode opts in (recommend | apply).
    startCapacityAutosizeTick();
    // Periodic sweep that deletes source archives no service or
    // build_job references (abandoned uploads) once past the orphan TTL.
    startSourceArchiveGcSweep();
    // CD-4: poll Cloudflare per pending BYO custom domain and advance its
    // status as ownership validates + the edge cert issues.
    startServiceCustomDomainStatusReconciler();
    // Serves the durable workflows that back the dispatcher. No-ops unless
    // the engine is configured, in which case the dispatcher is inline and
    // there is nothing for a runner to receive.
    startDurableRunner();
  });

function printBanner(hostname: string | undefined, port: number | undefined) {
  const host =
    !hostname || hostname === "::" || hostname === "0.0.0.0"
      ? "localhost"
      : hostname;
  const base = `http://${host}:${port}`;
  const webPort = process.env.WEB_PORT ?? "3600";
  const rows: Array<[string, string]> = [
    ["web", `http://localhost:${webPort}`],
    ["api", base],
    ["api docs", `${base}/docs`],
    ["api health", `${base}/health`],
  ];
  const w = Math.max(...rows.map(([k]) => k.length));
  const line = "-".repeat(
    w + 3 + Math.max(...rows.map(([, v]) => v.length)) + 4,
  );
  console.log(line);
  console.log(`  Stackberth (api)`);
  console.log(line);
  for (const [k, v] of rows) {
    console.log(`  ${k.padEnd(w)}  ${v}`);
  }
  console.log(line);
}

// Boot-time readiness summary for the platform config that degrades silently
// when unset (app-DNS creds, registry storage, ACME email). A `fail`/`warn`
// here means a feature is off, not that the process should die - loadConfig()
// already fail-closes the truly-required secrets. Surfaces the gap in logs so
// an SRE sees it at boot instead of via a tenant's browser TLS warning.
function logConfigPreflight() {
  const checks = platformConfigChecks();
  const icon = { ok: "OK  ", warn: "WARN", fail: "FAIL" } as const;
  const degraded = checks.filter((c) => c.status !== "ok");
  console.log(
    `  config preflight: ${checks.length - degraded.length}/${checks.length} ok`,
  );
  for (const c of checks) {
    if (c.status === "ok") continue;
    console.log(`    [${icon[c.status]}] ${c.name}: ${c.detail}`);
  }
}

export type App = typeof app;

export default app;
