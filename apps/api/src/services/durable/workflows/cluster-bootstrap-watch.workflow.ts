import { DURABLE_JOB_KIND } from "@aliturki/stackberth-common/constants";
import { BOOTSTRAP_EVENT_STATUS } from "@aliturki/stackberth-common/schemas";
import { defineWorkflow } from "@duraton/sdk";
import { hostClusterDoctorService } from "../../host-cluster-doctor.service";
import { bootstrapWatchEventName } from "../bootstrap-mirror";
import type { ClusterBootstrapWatchPayload } from "../jobs";

// No stage of install.sh/join.sh normally goes this long between a start and
// an end event (k3s + Cilium install is the slowest, and that is minutes,
// not tens of minutes) - past this with no new event means the operator's
// box is stuck, not just slow.
const STAGE_EVENT_TIMEOUT_MS = 15 * 60 * 1000;
// One event pair (start + end) per stage; the longest real bootstrap
// (install.sh, tunnel reach mode) runs 10 stages. Generous headroom over that
// bounds the loop without a real run ever hitting it.
const MAX_STAGE_EVENTS = 60;

type BootstrapProgressEvent = {
  stage: string;
  status: string;
  message: string | null;
};

// Durable observer for a single install.sh/join.sh run: waits on the same
// progress events reportProgress already persists (mirrored via
// mirrorBootstrapEvent), and - if the box goes quiet - runs the same
// read-only diagnosis an operator would from the console doctor panel, so
// the stall has a cause attached instead of just a timestamp.
export const clusterBootstrapWatchWorkflow =
  defineWorkflow<ClusterBootstrapWatchPayload>({
    name: DURABLE_JOB_KIND["cluster-bootstrap-watch"],
    retry: { maxAttempts: 1 },
    handler: async (ctx) => {
      const { hostClusterId } = ctx.event.data;
      const eventName = bootstrapWatchEventName(hostClusterId);

      for (let i = 0; i < MAX_STAGE_EVENTS; i++) {
        const progress = await ctx.step.waitForEvent<BootstrapProgressEvent>(
          `progress-${i}`,
          { event: eventName, timeout: STAGE_EVENT_TIMEOUT_MS },
        );

        if (!progress) {
          ctx.log.warn("bootstrap stalled: no progress event within timeout", {
            hostClusterId,
            waitIndex: i,
            timeoutMs: STAGE_EVENT_TIMEOUT_MS,
          });
          break;
        }

        ctx.log.info("bootstrap progress", { hostClusterId, ...progress });

        if (progress.status === BOOTSTRAP_EVENT_STATUS.error) {
          ctx.log.error("bootstrap stage failed", {
            hostClusterId,
            stage: progress.stage,
            message: progress.message,
          });
          return { outcome: "failed", stage: progress.stage };
        }

        if (
          progress.stage === "done" &&
          progress.status === BOOTSTRAP_EVENT_STATUS.end
        ) {
          ctx.log.info("bootstrap completed", { hostClusterId });
          return { outcome: "done" };
        }
      }

      const report = await ctx.step.run("diagnose-stall", () =>
        hostClusterDoctorService.diagnose(hostClusterId),
      );
      ctx.log.warn("bootstrap stalled; diagnosis attached", {
        hostClusterId,
        status: report.status,
      });
      return { outcome: "stalled", report };
    },
  });
