import { DURABLE_JOB_KIND } from "@aliturki/stackberth-common/constants";
import { defineWorkflow } from "@duraton/sdk";
import {
  buildPollSchedule,
  describeProbe,
  ENDPOINT_READINESS_TIMING,
  isEndpointServing,
} from "../../endpoint-readiness.policy";
import {
  markEndpointRunning,
  markEndpointServing,
  markEndpointSkipped,
  markEndpointUnconfirmed,
  probeEndpoint,
} from "../../endpoint-readiness-watcher.service";
import type { EndpointReadinessPayload } from "../jobs";

const MAX_POLL_INTERVAL_MS = 30_000;

const POLL_SCHEDULE = buildPollSchedule(
  ENDPOINT_READINESS_TIMING.timeoutMs,
  ENDPOINT_READINESS_TIMING.pollIntervalMs,
  MAX_POLL_INTERVAL_MS,
);

// Durable twin of startEndpointReadinessWatcher. It drives the same exported
// activities in the same order, so the two adapters cannot drift in what they
// write; the only difference is that each unit here is a memoized step that
// survives an api restart.
export const endpointReadinessWorkflow =
  defineWorkflow<EndpointReadinessPayload>({
    name: DURABLE_JOB_KIND["endpoint-readiness"],
    retry: { maxAttempts: 3 },
    handler: async (ctx) => {
      const { buildJobId, url, isPublic } = ctx.event.data;

      if (!isPublic || !url) {
        await ctx.step.run("skip", () => markEndpointSkipped(buildJobId));
        return { outcome: "skipped" };
      }

      await ctx.step.run("running", () => markEndpointRunning(buildJobId));

      let lastNote = "";
      for (const [index, waitMs] of POLL_SCHEDULE.entries()) {
        const probe = await ctx.step.run(`probe-${index}`, () =>
          probeEndpoint(url),
        );

        if (probe.status !== null && isEndpointServing(probe.status)) {
          const status = probe.status;
          await ctx.step.run("serving", () =>
            markEndpointServing(buildJobId, url, status),
          );
          ctx.log.info("endpoint is serving", { buildJobId, status });
          return { outcome: "serving", status };
        }

        lastNote = describeProbe(probe);
        await ctx.step.sleep(`wait-${index}`, waitMs);
      }

      // Resolves SUCCEEDED, matching the inline path: a slow edge must not
      // turn a running app red.
      await ctx.step.run("unconfirmed", () =>
        markEndpointUnconfirmed(buildJobId, url, lastNote),
      );
      ctx.log.warn("endpoint never confirmed reachable", {
        buildJobId,
        lastNote,
      });
      return { outcome: "unconfirmed" };
    },
  });
