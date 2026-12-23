import {
  CHECK_STATUS,
  HOST_CLUSTER_BOOTSTRAP_STATE,
} from "@aliturki/stackberth-common/constants";
import { hostClustersRepository } from "@aliturki/stackberth-db";
import { defineWorkflow } from "@duraton/sdk";
import { hostClusterDoctorService } from "../../host-cluster-doctor.service";

// Cron-triggered, not job-dispatched: unlike the DURABLE_JOB_KIND workflows,
// nothing in this app ever sends an event to start a run - the engine's own
// scheduler does, so this name has no DurableDispatcher counterpart and no
// inline fallback to keep in sync (a sweep that runs in-process, per api
// instance, on every restart, is not the same feature at all).
const CLUSTER_DOCTOR_SWEEP_WORKFLOW_NAME = "cluster-doctor-sweep";

// A denied/expired approval must never look identical to "healthy" in the
// run's own return value - callers of the run log (or a future console tile)
// need to tell "nothing was wrong" apart from "something was wrong and nobody
// signed off".
const SWEEP_OUTCOMES = [
  "healthy",
  "remediated",
  "denied",
  "remediation-failed",
] as const;
type SweepOutcome = (typeof SWEEP_OUTCOMES)[number];

// No unattended auto-heal: every fix this sweep would apply is the same
// hostClusterDoctorService.remediate() an admin already triggers by hand from
// the doctor panel, so the only new behaviour here is proposing it on a
// schedule instead of waiting for someone to notice. approval() pauses the
// run and shows up in Duraton's own approval inbox/MCP; a denial or a timeout
// both resolve to "leave it broken, log it" - remediate() never runs
// unsigned. 30 min covers the same-instance restart happening between
// checks, without leaving a real outage undetected for hours.
const APPROVAL_TIMEOUT_MS = 30 * 60 * 1000;

export const clusterDoctorSweepWorkflow = defineWorkflow({
  name: CLUSTER_DOCTOR_SWEEP_WORKFLOW_NAME,
  triggers: [{ cron: "*/30 * * * *" }],
  retry: { maxAttempts: 1 },
  // One run per tick even if the previous sweep is still working through a
  // long cluster list - two overlapping sweeps would double up on approval
  // requests for the same unhealthy cluster.
  singleton: { mode: "skip" },
  handler: async (ctx) => {
    const clusters = await ctx.step.run("list-active-clusters", async () => {
      const all = await hostClustersRepository.listAll();
      return all
        .filter((c) => c.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active)
        .map((c) => ({ id: c.id, slug: c.slug }));
    });

    const outcomes: Record<SweepOutcome, string[]> = {
      healthy: [],
      remediated: [],
      denied: [],
      "remediation-failed": [],
    };

    for (const cluster of clusters) {
      const report = await ctx.step.run(`diagnose-${cluster.id}`, () =>
        hostClusterDoctorService.diagnose(cluster.id),
      );
      if (report.status === CHECK_STATUS.ok) {
        outcomes.healthy.push(cluster.slug);
        continue;
      }

      const failing = report.checks.filter((c) => c.status !== CHECK_STATUS.ok);
      const decision = await ctx.step.approval(`approve-${cluster.id}`, {
        tool: "hostClusterDoctorService.remediate",
        args: { hostClusterId: cluster.id },
        risk: "medium",
        summary: `${cluster.slug} is ${report.status}: ${failing
          .map((c) => c.name)
          .join(", ")}`,
        context: JSON.stringify(failing),
        timeout: APPROVAL_TIMEOUT_MS,
      });

      if (decision.status !== "approved") {
        ctx.log.warn("doctor sweep: remediation not approved", {
          hostClusterId: cluster.id,
          slug: cluster.slug,
          decision: decision.status,
        });
        outcomes.denied.push(cluster.slug);
        continue;
      }

      try {
        const remediation = await ctx.step.run(`remediate-${cluster.id}`, () =>
          hostClusterDoctorService.remediate(cluster.id),
        );
        ctx.log.info("doctor sweep: remediated", {
          hostClusterId: cluster.id,
          slug: cluster.slug,
          status: remediation.report.status,
        });
        outcomes.remediated.push(cluster.slug);
      } catch (err) {
        ctx.log.error("doctor sweep: remediation failed", {
          hostClusterId: cluster.id,
          slug: cluster.slug,
          error: err instanceof Error ? err.message : String(err),
        });
        outcomes["remediation-failed"].push(cluster.slug);
      }
    }

    return outcomes;
  },
});
