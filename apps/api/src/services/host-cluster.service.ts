import { config } from "@aliturki/stackberth-common/config";
import {
  APISERVER_REACH_MODE,
  CLUSTER_REACH_MODE,
  HOST_CLUSTER_BOOTSTRAP_STATE,
  TAILSCALE_OPERATOR_PROXY_TAG,
  TAILSCALE_OPERATOR_TAG,
} from "@aliturki/stackberth-common/constants";
import {
  type AttachKubeconfigInput,
  CLUSTER_TIER,
  type CleanupStepKey,
  type CleanupStepResult,
  type CleanupStepStatus,
  type CreateHostClusterInput,
  deriveHostClusterSlug,
  type HostClusterDeleteReport,
  type ResourceOverrides,
  type UpdateHostClusterInput,
} from "@aliturki/stackberth-common/schemas";
import { tailscale } from "@aliturki/stackberth-core/clients";
import { overrideFloorViolation } from "@aliturki/stackberth-core/manifest";
import {
  clusterNodesRepository,
  type HostClusterRow,
  hostClustersRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";
import { decryptPayload, encryptPayload } from "@aliturki/stackberth-db/crypto";
import { isUniqueViolation } from "../lib/db-errors";
import {
  BadRequestError,
  ConflictError,
  errorMessage,
  NotFoundError,
} from "../lib/errors";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { createWithUniqueSlug } from "../lib/slug";
import {
  getBootstrapClientTag,
  getBootstrapTailscaleClient,
  getPerClusterTailscaleClient,
} from "../lib/tailscale";
import {
  ensureClusterTagPolicy,
  removeClusterTagPolicy,
} from "../lib/tailscale-acl-ops";
import { clusterOperatorHostname } from "./cluster-bootstrap.service";
import { detachHostClusterFromNodeInformer } from "./cluster-node-status-informer.service";
import { detachHostClusterFromDeployStatusInformer } from "./deploy-status-informer.service";
import {
  ensureApiserverAccess,
  removeApiserverAccess,
} from "./host-cluster-apiserver-access.service";
import {
  removeHostClusterAppDns,
  syncHostClusterAppDns,
} from "./host-cluster-app-dns.service";
import { reconcileHostClusterEdgeCerts } from "./host-cluster-edge-cert.service";
import {
  ensureHostClusterTunnelEdge,
  removeHostClusterTunnel,
} from "./host-cluster-tunnel.service";
import { detachHostClusterFromManagedServiceInformer } from "./managed-service-status-informer.service";
import { detachHostClusterFromTemplateInstanceInformer } from "./template-instance-status-informer.service";

const SLUG_CONSTRAINT = "host_cluster_tenant_slug_uidx";
const TAG_CONSTRAINT = "host_cluster_tailscale_tag_uidx";
// Cap bootstrap_error so a pathological API response can't bloat the row;
// the column is unbounded text otherwise.
const MAX_ERROR_LEN = 1024;
const JOIN_KEY_TTL_SECONDS = 30 * 60;

function deriveTailscaleTag(tenantSlug: string, clusterSlug: string): string {
  return `tag:tenant-${tenantSlug}-${clusterSlug}`;
}

// Reject a tier/override combination the deploy path can't honor before it
// touches the row: `dedicated` has no sizing spec yet (resolveNamespacePlan
// would throw on every deploy + reconcile), and a workload override below the
// namespace floor makes the LimitRange max < min/default, which the apiserver
// rejects wholesale so the tenant can admit no pods.
function assertPlanSettable(input: {
  tier?: string;
  resourceOverrides?: ResourceOverrides | null;
}): void {
  if (input.tier === CLUSTER_TIER.DEDICATED) {
    throw new BadRequestError(
      "dedicated tier is not yet supported; pick hobby or pro",
      "host_cluster.tier_unavailable",
    );
  }
  const violation = overrideFloorViolation(input.resourceOverrides);
  if (violation) {
    throw new BadRequestError(violation, "host_cluster.override_below_floor");
  }
}

export type BootstrapHostClusterResult = {
  row: HostClusterRow;
  tailscaleOauthClientSecret: string | null;
};

// Failure persists to bootstrap_error + flips state to 'failed' for retry.
// Orphan OAuth clients are best-effort revoked on inner-failure paths.
async function runBootstrap(row: HostClusterRow): Promise<{
  updated: HostClusterRow;
  tailscaleOauthClientSecret: string | null;
}> {
  try {
    const ts = getBootstrapTailscaleClient();
    // The bootstrap client's tag must own the per-cluster tag or POST /keys
    // returns 400 "tags are invalid or not permitted". autogroup:admin lets
    // human admins also issue keys via the Tailscale console. The same call
    // adds the intra-tag self-grant so the cluster's nodes can reach each other
    // (the k3s worker->server join rides the tailnet); without it deny-by-default
    // silently blocks the join.
    const bootstrapTag = await getBootstrapClientTag();
    await ensureClusterTagPolicy(ts, row.tailscaleTag, [
      "autogroup:admin",
      bootstrapTag,
    ]);
    const created = await ts.oauthClients.create({
      description: `stackberth bootstrap ${row.tenantId} ${row.slug}`,
      scopes: ["auth_keys"],
      tags: [row.tailscaleTag],
    });
    // Operator client: the Tailscale operator runs it in-cluster to manage its
    // own device + the API server proxy device (devices:core) and bring up
    // proxy pods (auth_keys). Tagged with the global operator/proxy tags whose
    // owners are configured once in the tailnet ACL (see Phase A setup), not
    // the per-cluster tag. install.sh feeds it to the operator helm chart.
    // The operator's only job is the API-server proxy, so a cf-tunnel-access
    // cluster does not need it - the console reaches the apiserver through the
    // cluster's Cloudflare Tunnel instead. Skipping the client here is what
    // lets install.sh skip the operator install entirely.
    const needsOperator =
      row.apiserverReachMode !== APISERVER_REACH_MODE["cf-tunnel-access"];
    let operatorClient: { id: string; secret: string } | null = null;
    try {
      if (needsOperator) {
        operatorClient = await ts.oauthClients.create({
          description: `stackberth operator ${row.tenantId} ${row.slug}`,
          scopes: ["devices:core", "auth_keys"],
          tags: [TAILSCALE_OPERATOR_TAG, TAILSCALE_OPERATOR_PROXY_TAG],
        });
      }
      const encrypted = await encryptPayload(created.secret);
      const encryptedOperator = operatorClient
        ? await encryptPayload(operatorClient.secret)
        : null;
      const updated = await hostClustersRepository.attachBootstrapOauthClient({
        id: row.id,
        oauthClientId: created.id,
        encryptedOauthClientSecret: encrypted,
        operatorOauthClientId: operatorClient?.id ?? null,
        encryptedOperatorOauthClientSecret: encryptedOperator,
      });
      if (!updated) throw new NotFoundError("HostCluster");
      if (!needsOperator) {
        // The tunnel and its Access edge must exist BEFORE the box runs
        // install.sh: the connector token is handed to it, and until the
        // connector dials out the console has no route to the apiserver. A
        // failure here throws, so the wizard shows a failed bootstrap rather
        // than a cluster that can never be reached.
        const edge = await ensureHostClusterTunnelEdge(updated);
        // "skipped" means app reach is not tunnel, "disabled" means no platform
        // CF credentials. Either way there is no tunnel for the apiserver to
        // ride, and every later step (credentials fetch, handback, addons)
        // would fail with something far less diagnosable than this.
        if (edge.status !== "provisioned") {
          throw new BadRequestError(
            edge.status === "skipped"
              ? "apiserver reach is set to Cloudflare Tunnel, so this cluster's app reach must also be Cloudflare Tunnel; change it and re-run bootstrap"
              : "Cloudflare Tunnel provisioning is not configured on this platform; the apiserver cannot be reached over a tunnel",
            "host_cluster.tunnel_reach_unavailable",
          );
        }
        const withTunnel = await hostClustersRepository.getById(updated.id);
        if (withTunnel) await ensureApiserverAccess(withTunnel);
        return {
          updated:
            (await hostClustersRepository.getById(updated.id)) ?? updated,
          tailscaleOauthClientSecret: created.secret,
        };
      }
      return { updated, tailscaleOauthClientSecret: created.secret };
    } catch (innerErr) {
      await revokeOAuthClient(ts, created.id, row.id);
      if (operatorClient)
        await revokeOAuthClient(ts, operatorClient.id, row.id);
      throw innerErr;
    }
  } catch (err) {
    const message = errorMessage(err);
    console.warn(
      "[host-cluster-bootstrap] failed",
      row.id,
      message.slice(0, MAX_ERROR_LEN),
    );
    const updated = await hostClustersRepository.setFailed({
      id: row.id,
      error: message.slice(0, MAX_ERROR_LEN),
    });
    return {
      updated: updated ?? row,
      tailscaleOauthClientSecret: null,
    };
  }
}

export const hostClusterService = {
  async listAll(): Promise<HostClusterRow[]> {
    return hostClustersRepository.listAll();
  },

  async getById(id: string): Promise<HostClusterRow> {
    const row = await hostClustersRepository.getById(id);
    if (!row) throw new NotFoundError("HostCluster");
    return row;
  },

  async create(input: CreateHostClusterInput): Promise<HostClusterRow> {
    assertPlanSettable({ tier: input.tier });
    const tenant = await tenantsRepository.getById(input.tenantId);
    if (!tenant) throw new NotFoundError("Tenant");
    const base = deriveHostClusterSlug(input.displayName);
    try {
      return await createWithUniqueSlug({
        base,
        slugConstraint: SLUG_CONSTRAINT,
        tryCreate: (slug) =>
          hostClustersRepository.create({
            tenantId: input.tenantId,
            slug,
            displayName: input.displayName,
            region: input.region,
            provider: input.provider,
            tailscaleTag: deriveTailscaleTag(tenant.slug, slug),
            // cf-tunnel-access reaches the apiserver over the cluster's own
            // Cloudflare Tunnel, so such a cluster has no working shape without
            // one. When the operator expressed no app-reach preference, follow
            // the apiserver mode rather than letting the public-ip default
            // produce a cluster that can never be reached.
            reachMode:
              input.reachMode ??
              (config.APISERVER_REACH_MODE ===
              APISERVER_REACH_MODE["cf-tunnel-access"]
                ? CLUSTER_REACH_MODE.tunnel
                : undefined),
            apiserverReachMode: config.APISERVER_REACH_MODE,
            ingressPublicIps: input.ingressPublicIps,
            tier: input.tier,
          }),
      });
    } catch (err) {
      if (isUniqueViolation(err, TAG_CONSTRAINT)) {
        throw new ConflictError(
          "tailscale tag already in use by another host cluster",
          "host_cluster.tag_conflict",
        );
      }
      throw err;
    }
  },

  async bootstrap(id: string): Promise<BootstrapHostClusterResult> {
    const row = await hostClustersRepository.getById(id);
    if (!row) throw new NotFoundError("HostCluster");
    if (
      row.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.pending &&
      row.bootstrapState !== HOST_CLUSTER_BOOTSTRAP_STATE.failed
    ) {
      throw new BadRequestError(
        `host cluster is in state '${row.bootstrapState}'; bootstrap only applies to 'pending' or 'failed'`,
        "host_cluster.bootstrap_not_applicable",
      );
    }
    const { updated, tailscaleOauthClientSecret } = await runBootstrap(row);
    return { row: updated, tailscaleOauthClientSecret };
  },

  // Reveal-on-demand join key for the onboarding UI and for manually adding a
  // node. Nothing is persisted: the key is tag-scoped, single-use and expires
  // in 30 minutes, so the operator re-reveals rather than looking one up.
  async issueJoinKey(
    id: string,
  ): Promise<{ tailscaleTag: string; authKey: string; expirySeconds: number }> {
    const row = await hostClustersRepository.getById(id);
    if (!row) throw new NotFoundError("HostCluster");
    if (
      !row.tailscaleOauthClientId ||
      !row.tailscaleOauthClientSecretEncryptedB64
    ) {
      throw new BadRequestError(
        "host cluster has no Tailscale credentials yet; run bootstrap first",
        "host_cluster.not_bootstrapped",
      );
    }
    const ts = getPerClusterTailscaleClient({
      clientId: row.tailscaleOauthClientId,
      clientSecret: await decryptPayload(
        row.tailscaleOauthClientSecretEncryptedB64,
      ),
    });
    const issued = await ts.authKeys.create({
      description: `node ${row.slug}`.slice(0, 50),
      tags: [row.tailscaleTag],
      reusable: false,
      ephemeral: false,
      preauthorized: true,
      expirySeconds: JOIN_KEY_TTL_SECONDS,
    });
    return {
      tailscaleTag: row.tailscaleTag,
      authKey: issued.key,
      expirySeconds: JOIN_KEY_TTL_SECONDS,
    };
  },

  async attachKubeconfig(
    id: string,
    input: AttachKubeconfigInput,
  ): Promise<HostClusterRow> {
    const encrypted = await encryptPayload(input.kubeconfigYaml);
    const updated = await hostClustersRepository.attachKubeconfig({
      id,
      encryptedKubeconfig: encrypted,
      transitionToActive: true,
    });
    if (!updated) throw new NotFoundError("HostCluster");
    getHostClusterRegistry().invalidate(id);
    return updated;
  },

  async update(
    id: string,
    input: UpdateHostClusterInput,
  ): Promise<HostClusterRow> {
    const row = await hostClustersRepository.getById(id);
    if (!row) throw new NotFoundError("HostCluster");

    assertPlanSettable({
      tier: input.tier,
      resourceOverrides: input.resourceOverrides,
    });

    // Re-derive the Tailscale tag from the new tenant only when no live
    // OAuth client owns the old tag yet (states `pending`/`failed`). For
    // ready/active hosts, the existing OAuth client + live machines hold
    // the old tag; touching it would orphan them. The DB tenantId still
    // flips so ownership/billing follows the new tenant, but the operator
    // does the re-tag separately (delete + recreate, or a dedicated
    // re-install flow).
    let nextTailscaleTag: string | undefined;
    if (input.tenantId && input.tenantId !== row.tenantId) {
      const newTenant = await tenantsRepository.getById(input.tenantId);
      if (!newTenant) throw new NotFoundError("Tenant");
      if (
        row.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.pending ||
        row.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.failed
      ) {
        nextTailscaleTag = deriveTailscaleTag(newTenant.slug, row.slug);
      }
    }

    try {
      const updated = await hostClustersRepository.update({
        id,
        displayName: input.displayName,
        tenantId: input.tenantId,
        tailscaleTag: nextTailscaleTag,
        reachMode: input.reachMode,
        ingressPublicIps: input.ingressPublicIps,
        capacityAutosizeMode: input.capacityAutosizeMode,
        tier: input.tier,
        resourceOverrides: input.resourceOverrides,
      });
      if (!updated) throw new NotFoundError("HostCluster");
      // Reach config drives the public wildcard DNS; resync so an IP/mode
      // edit takes effect without waiting for a re-handback. Best-effort.
      void syncHostClusterAppDns(updated).catch((err: unknown) =>
        console.warn("[host-cluster] app-DNS resync after update failed", {
          hostClusterId: id,
          err: errorMessage(err),
        }),
      );
      // A flip TO tunnel reach needs a CF custom hostname per already-deployed
      // public app (ensureAppEdgeCert only fires on deploy); reconcile so the
      // flip is self-healing. No-op for public-ip. Best-effort.
      void reconcileHostClusterEdgeCerts(updated).catch((err: unknown) =>
        console.warn("[host-cluster] edge-cert reconcile after update failed", {
          hostClusterId: id,
          err: errorMessage(err),
        }),
      );
      return updated;
    } catch (err) {
      if (isUniqueViolation(err, TAG_CONSTRAINT)) {
        throw new ConflictError(
          "tailscale tag already in use by another host cluster",
          "host_cluster.tag_conflict",
        );
      }
      throw err;
    }
  },

  // Cascade-clean every platform-side resource the bootstrap flow stood up:
  // per-cluster tagged tailnet devices, the operator device (global tag, so
  // matched by hostname), both per-cluster OAuth clients, the cluster's
  // ACL tag policy (tagOwner + self-grant), and the tenant's wildcard app-DNS
  // records (one cluster per tenant). All cleanups run via the platform
  // bootstrap Tailscale client (the per-cluster clients can't list/delete
  // devices). Each step is best-effort + logged so an outside outage never
  // blocks the DB delete. Tailscale never recycles hostnames, so a leaked
  // operator device would break re-bootstrap via MagicDNS.
  async softDelete(id: string): Promise<HostClusterDeleteReport> {
    const row = await hostClustersRepository.getById(id);
    if (!row) throw new NotFoundError("HostCluster");

    const cleanup: CleanupStepResult[] = [
      await cleanupTailnetDevices(row),
      await cleanupOperatorDevice(row),
      await cleanupPerClusterOAuthClient(row),
      await cleanupOperatorOAuthClient(row),
      await cleanupClusterTagPolicy(row),
      await cleanupTunnel(row),
      await cleanupApiserverAccess(row),
      await cleanupAppDns(row),
    ];

    const nodeCount = await clusterNodesRepository.softDeleteByHostCluster(id);
    cleanup.push(
      step("nodeRows", "ok", nodeCount ? `${nodeCount} removed` : "none"),
    );

    const ok = await hostClustersRepository.softDelete(id);
    if (!ok) throw new NotFoundError("HostCluster");
    cleanup.push(step("hostRecord", "ok", null));

    getHostClusterRegistry().invalidate(id);
    // Stop every per-cluster watch so we don't keep dialing a deleted cluster.
    detachHostClusterFromNodeInformer(id);
    detachHostClusterFromManagedServiceInformer(id);
    detachHostClusterFromDeployStatusInformer(id);
    detachHostClusterFromTemplateInstanceInformer(id);

    return { ok: true, cleanup };
  },
};

function step(
  key: CleanupStepKey,
  status: CleanupStepStatus,
  detail: string | null,
): CleanupStepResult {
  return { key, status, detail };
}

// The operator + its API server proxy run on the shared tag:k8s-operator (not
// the per-cluster tag), so cleanupTailnetDevices misses them. Match by the
// cluster's unique operator hostname (cuid2 suffix => no cross-cluster hit).
async function cleanupOperatorDevice(
  row: HostClusterRow,
): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "operatorDevice";
  try {
    const opHostname = clusterOperatorHostname(row);
    const ts = getBootstrapTailscaleClient();
    const devices = await ts.devices.list({ tag: TAILSCALE_OPERATOR_TAG });
    const matches = devices.filter((d) => d.name.includes(opHostname));
    if (matches.length === 0) return step(key, "skipped", "none");
    let deleted = 0;
    let failed = 0;
    for (const device of matches) {
      try {
        const result = await ts.devices.delete(device.id);
        deleted += 1;
        console.log("[host-cluster] operator device delete", {
          hostClusterId: row.id,
          deviceId: device.id,
          deviceName: device.name,
          deleted: result.deleted,
        });
      } catch (innerErr) {
        failed += 1;
        if (!isTailscaleScopeError(innerErr)) {
          console.warn("[host-cluster] operator device delete failed", {
            hostClusterId: row.id,
            deviceId: device.id,
            err: errorMessage(innerErr),
          });
        }
      }
    }
    if (failed)
      return step(key, "failed", `${deleted} removed, ${failed} failed`);
    return step(key, "ok", `${deleted} removed`);
  } catch (err) {
    console.warn("[host-cluster] operator device cleanup failed", {
      hostClusterId: row.id,
      err: errorMessage(err),
    });
    return step(key, "failed", errorMessage(err));
  }
}

// Delete every tailnet device tagged with this cluster's tag (server, agents,
// Operator-managed proxy device). Uses the platform bootstrap client. The
// `devices:core` scope is REQUIRED on the platform Tailscale OAuth client;
// without it list/delete return 403 and the orphan devices leak. A 403 here
// gets a one-shot pointer to the fix instead of N noisy generic warnings.
const SCOPE_MISSING_DETAIL =
  "Tailscale OAuth client missing devices:core scope; devices orphaned";

async function cleanupTailnetDevices(
  row: HostClusterRow,
): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "tailnetDevices";
  try {
    const ts = getBootstrapTailscaleClient();
    const devices = await ts.devices.list({ tag: row.tailscaleTag });
    if (devices.length === 0) return step(key, "skipped", "none");
    let deleted = 0;
    let failed = 0;
    let scopeError = false;
    for (const device of devices) {
      try {
        const result = await ts.devices.delete(device.id);
        deleted += 1;
        console.log("[host-cluster] tailnet device delete", {
          hostClusterId: row.id,
          deviceId: device.id,
          deviceName: device.name,
          deleted: result.deleted,
        });
      } catch (innerErr) {
        failed += 1;
        if (isTailscaleScopeError(innerErr) && !scopeError) {
          console.error(
            "[host-cluster] tailnet device cleanup is leaking devices: " +
              "the platform Tailscale OAuth client is missing the `devices:core` scope. " +
              "Add it in the Tailscale admin (Settings -> OAuth clients) and retry.",
            { hostClusterId: row.id, tailscaleTag: row.tailscaleTag },
          );
          scopeError = true;
        } else if (!isTailscaleScopeError(innerErr)) {
          console.warn("[host-cluster] tailnet device delete failed", {
            hostClusterId: row.id,
            deviceId: device.id,
            err: errorMessage(innerErr),
          });
        }
      }
    }
    if (scopeError) return step(key, "failed", SCOPE_MISSING_DETAIL);
    if (failed)
      return step(key, "failed", `${deleted} removed, ${failed} failed`);
    return step(key, "ok", `${deleted} removed`);
  } catch (err) {
    if (isTailscaleScopeError(err)) {
      console.error(
        "[host-cluster] tailnet device list refused: " +
          "platform Tailscale OAuth client missing `devices:core` scope. " +
          "Add it in the Tailscale admin (Settings -> OAuth clients) and retry.",
        { hostClusterId: row.id, tailscaleTag: row.tailscaleTag },
      );
      return step(key, "failed", SCOPE_MISSING_DETAIL);
    }
    console.warn("[host-cluster] tailnet device cleanup failed", {
      hostClusterId: row.id,
      err: errorMessage(err),
    });
    return step(key, "failed", errorMessage(err));
  }
}

function isTailscaleScopeError(err: unknown): boolean {
  return (
    err instanceof tailscale.TailscaleHttpError &&
    (err.status === 403 || err.status === 401)
  );
}

// Best-effort revoke of one OAuth client via the platform bootstrap client
// (per-cluster clients only have `auth_keys` scope and can't revoke). Shared by
// the bootstrap-rollback path and softDelete's two cleanup calls.
async function revokeOAuthClient(
  ts: ReturnType<typeof getBootstrapTailscaleClient>,
  clientId: string,
  hostClusterId: string,
): Promise<boolean> {
  try {
    await ts.oauthClients.delete(clientId);
    return true;
  } catch (err) {
    console.warn("[host-cluster] OAuth client revoke failed", {
      hostClusterId,
      clientId,
      err: errorMessage(err),
    });
    return false;
  }
}

// Revoke the per-cluster OAuth client. Decoupled from the device sweep (both use
// the bootstrap client); keep last because it blocks any in-flight node join
// still trying to redeem an auth-key.
async function cleanupPerClusterOAuthClient(
  row: HostClusterRow,
): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "perClusterOAuthClient";
  if (!row.tailscaleOauthClientId) return step(key, "skipped", "none");
  const ok = await revokeOAuthClient(
    getBootstrapTailscaleClient(),
    row.tailscaleOauthClientId,
    row.id,
  );
  return ok ? step(key, "ok", null) : step(key, "failed", "revoke failed");
}

async function cleanupOperatorOAuthClient(
  row: HostClusterRow,
): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "operatorOAuthClient";
  if (!row.tailscaleOperatorOauthClientId) return step(key, "skipped", "none");
  const ok = await revokeOAuthClient(
    getBootstrapTailscaleClient(),
    row.tailscaleOperatorOauthClientId,
    row.id,
  );
  return ok ? step(key, "ok", null) : step(key, "failed", "revoke failed");
}

// Strip the cluster's tagOwner + intra-tag self-grant from the tailnet ACL so a
// retired cluster leaves no orphaned policy. Best-effort + logged like the
// other cleanups; a scope/ETag failure here never blocks the DB delete.
async function cleanupClusterTagPolicy(
  row: HostClusterRow,
): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "tagPolicy";
  try {
    await removeClusterTagPolicy(
      getBootstrapTailscaleClient(),
      row.tailscaleTag,
    );
    return step(key, "ok", null);
  } catch (err) {
    console.warn("[host-cluster] tag policy cleanup failed", {
      hostClusterId: row.id,
      tailscaleTag: row.tailscaleTag,
      err: errorMessage(err),
    });
    return step(key, "failed", errorMessage(err));
  }
}

// Delete the CF tunnel + in-cluster connector for tunnel-reach clusters.
async function cleanupTunnel(row: HostClusterRow): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "tunnel";
  const res = await removeHostClusterTunnel(row);
  if (res.skipped) return step(key, "skipped", "not configured");
  if (res.failures.length) return step(key, "failed", res.failures.join(", "));
  return step(key, "ok", null);
}

// Delete the Access application, its service token, and the apiserver CNAME.
// Leaving the token behind would keep a live credential for a cluster that no
// longer exists.
async function cleanupApiserverAccess(
  row: HostClusterRow,
): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "apiserverAccess";
  const res = await removeApiserverAccess(row);
  if (res.skipped) return step(key, "skipped", "not configured");
  if (res.failures.length) return step(key, "failed", res.failures.join(", "));
  return step(key, "ok", null);
}

// Delete the tenant's wildcard app-DNS record set (this cluster's node IPs).
// Best-effort + logged; a CF outage never blocks the DB delete.
async function cleanupAppDns(row: HostClusterRow): Promise<CleanupStepResult> {
  const key: CleanupStepKey = "appDns";
  try {
    const res = await removeHostClusterAppDns(row);
    if (res.skipped) return step(key, "skipped", "not configured");
    if (res.failed) {
      return step(key, "failed", `${res.deleted} removed, ${res.failed} left`);
    }
    return step(key, "ok", res.deleted ? `${res.deleted} removed` : "none");
  } catch (err) {
    console.warn("[host-cluster] app-DNS cleanup failed", {
      hostClusterId: row.id,
      err: errorMessage(err),
    });
    return step(key, "failed", errorMessage(err));
  }
}
