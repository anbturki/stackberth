import {
  CLUSTER_REACH_MODE,
  DOCTOR_CATEGORY,
} from "@aliturki/stackberth-common/constants";
import { errorMessage } from "../lib/errors";
import { platformConfigChecks } from "../lib/platform-config-preflight";
import { reconcileClusterNodes } from "./cluster-node-status-informer.service";
import { hostClusterService } from "./host-cluster.service";
import { hostClusterAddonService } from "./host-cluster-addon.service";
import { ensureApiserverAccess } from "./host-cluster-apiserver-access.service";
import { syncHostClusterAppDns } from "./host-cluster-app-dns.service";
import {
  addonChecks,
  agentJoinChecks,
  type DoctorCheck,
  failingRequiredAddons,
  reachModeChecks,
  rollup,
} from "./host-cluster-doctor.checks";
import { reconcileHostClusterEdgeCerts } from "./host-cluster-edge-cert.service";
import {
  type HealthCheckStatus,
  hostClusterHealthService,
} from "./host-cluster-health.service";
import { ensureHostClusterTunnel } from "./host-cluster-tunnel.service";

export type { DoctorCheck } from "./host-cluster-doctor.checks";

const REMEDIATION_STATUSES = ["applied", "skipped", "failed"] as const;
export type RemediationStatus = (typeof REMEDIATION_STATUSES)[number];
const REMEDIATION_STATUS = Object.fromEntries(
  REMEDIATION_STATUSES.map((s) => [s, s]),
) as { readonly [S in RemediationStatus]: S };

export type RemediationResult = {
  action: string;
  status: RemediationStatus;
  detail: string;
};

export type RemediationReport = {
  results: RemediationResult[];
  report: DoctorReport;
};

export type DoctorReport = {
  status: HealthCheckStatus;
  checks: DoctorCheck[];
  ranAt: string;
};

// A raw failure message can name a platform env var (the credential decrypt
// path does), which must never reach an operator panel or MCP tool output.
const STEP_FAILED_DETAIL = "step failed; see the server logs for details";

// Every step answers the same question - did it change anything - so the
// applied/skipped decision is made once here instead of in each step.
function stepOutcome(
  applied: boolean,
  appliedDetail: string,
  skippedDetail: string,
): Omit<RemediationResult, "action"> {
  if (!applied) {
    return { status: REMEDIATION_STATUS.skipped, detail: skippedDetail };
  }
  return { status: REMEDIATION_STATUS.applied, detail: appliedDetail };
}

function appDnsDetail(
  dns: Awaited<ReturnType<typeof syncHostClusterAppDns>>,
): string {
  if (dns.status === "synced") {
    return `wildcard ${dns.host} -> ${dns.ips.join(", ")}`;
  }
  if (dns.status === "tunnel") {
    return `wildcard ${dns.host} -> ${dns.target}`;
  }
  return `no change (${dns.status})`;
}

export const hostClusterDoctorService = {
  // Read-only diagnosis: platform config preflight (no cluster reach) + live
  // cluster health (apiserver/nodes/Cilium) + agent join state + core-addon
  // presence. remediate() applies the console-actionable fixes.
  async diagnose(hostClusterId: string): Promise<DoctorReport> {
    const cluster = await hostClusterService.getById(hostClusterId);

    const [health, addons, agents] = await Promise.all([
      hostClusterHealthService.getLiveHealth(hostClusterId),
      addonChecks(hostClusterId, cluster.registryMode),
      agentJoinChecks(hostClusterId),
    ]);

    const checks: DoctorCheck[] = [
      ...platformConfigChecks().map(
        (c): DoctorCheck => ({ ...c, category: DOCTOR_CATEGORY.config }),
      ),
      ...health.checks.map(
        (c): DoctorCheck => ({ ...c, category: DOCTOR_CATEGORY.reach }),
      ),
      ...reachModeChecks(cluster),
      ...agents,
      ...addons,
    ];

    return {
      status: rollup(checks),
      checks,
      ranAt: new Date().toISOString(),
    };
  },

  // Apply the console-actionable fixes, then re-diagnose. Config gaps (missing
  // secrets) are deliberately NOT auto-fixed - they need a platform config
  // value + a console roll, so they stay advisory in the report's remediation
  // hints. Each step is isolated: one failure still runs the rest and the fresh
  // report shows what remains.
  async remediate(hostClusterId: string): Promise<RemediationReport> {
    let cluster = await hostClusterService.getById(hostClusterId);

    const runStep = async (
      action: string,
      fn: () => Promise<Omit<RemediationResult, "action">>,
    ): Promise<RemediationResult> => {
      try {
        return { action, ...(await fn()) };
      } catch (err) {
        console.error(
          "[host-cluster-doctor] remediation step failed",
          { hostClusterId, action },
          errorMessage(err),
        );
        return {
          action,
          status: REMEDIATION_STATUS.failed,
          detail: STEP_FAILED_DETAIL,
        };
      }
    };

    const results: RemediationResult[] = [];

    // First: a node that registered while its join script was dying (or while
    // the watch was down) still shows as 'joining', which would make the agent
    // check cry wolf. Re-read the truth from the cluster.
    results.push(
      await runStep("reconcile node inventory", async () => {
        const { seen, changed, failed, skipped } =
          await reconcileClusterNodes(hostClusterId);
        if (skipped) {
          return {
            status: REMEDIATION_STATUS.skipped,
            detail: "cluster is not active or has no attached credentials",
          };
        }
        const failedSuffix =
          failed > 0 ? `; ${failed} node(s) failed to update` : "";
        return stepOutcome(
          changed > 0,
          `${changed} of ${seen} node(s) updated${failedSuffix}`,
          `${seen} node(s) already in sync${failedSuffix}`,
        );
      }),
    );

    results.push(
      await runStep("install required addons", async () => {
        const { installed } =
          await hostClusterAddonService.installRequired(hostClusterId);
        return stepOutcome(
          installed.length > 0,
          `installed ${installed.map((r) => r.kind).join(", ")}`,
          "all required addons already present",
        );
      }),
    );

    // installRequired only fills in MISSING addons, so a required one that is
    // present but wedged (CrashLoopBackOff, workload wiped) survives it
    // untouched. Re-run the render+SSA for exactly those.
    results.push(
      await runStep("repair broken required addons", async () => {
        const broken = await failingRequiredAddons(
          hostClusterId,
          cluster.registryMode,
        );
        for (const kind of broken) {
          await hostClusterAddonService.repair(hostClusterId, kind);
        }
        return stepOutcome(
          broken.length > 0,
          `reinstalling ${broken.join(", ")}`,
          "all required addons are running",
        );
      }),
    );

    // Reprovision the tunnel + in-cluster connector for reachMode=tunnel
    // clusters (no-op otherwise). Runs before the DNS resync so a freshly
    // created cfTunnelId is in the row the resync re-reads.
    results.push(
      await runStep("provision tunnel connector", async () => {
        const tunnel = await ensureHostClusterTunnel(cluster);
        if (tunnel.status !== "skipped") {
          cluster = await hostClusterService.getById(hostClusterId);
        }
        return stepOutcome(
          tunnel.status === "provisioned",
          `tunnel ${tunnel.tunnelId} + connector reconciled`,
          `no change (${tunnel.status})`,
        );
      }),
    );

    // After the tunnel step so the cfTunnelId the CNAME targets is in the row.
    results.push(
      await runStep("provision apiserver Access", async () => {
        const access = await ensureApiserverAccess(cluster);
        if (access.status !== "skipped") {
          cluster = await hostClusterService.getById(hostClusterId);
        }
        return stepOutcome(
          access.status === "provisioned",
          `${access.hostname} gated by service token`,
          `no change (${access.status})`,
        );
      }),
    );

    results.push(
      await runStep("resync app-DNS wildcard", async () => {
        const dns = await syncHostClusterAppDns(cluster);
        const synced = dns.status === "synced" || dns.status === "tunnel";
        const detail = appDnsDetail(dns);
        return stepOutcome(synced, detail, detail);
      }),
    );

    results.push(
      await runStep("reconcile app edge certs", async () => {
        const reconciled = await reconcileHostClusterEdgeCerts(cluster);
        const detail =
          cluster.reachMode === CLUSTER_REACH_MODE.tunnel
            ? `ensured ${reconciled} app host edge cert(s)`
            : "not tunnel reach; edge certs not used";
        return stepOutcome(reconciled > 0, detail, detail);
      }),
    );

    return { results, report: await this.diagnose(hostClusterId) };
  },
};
