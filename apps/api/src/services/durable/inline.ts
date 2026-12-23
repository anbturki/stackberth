import {
  DURABLE_DISPATCHER_KIND,
  DURABLE_JOB_KIND,
} from "@aliturki/stackberth-common/constants";
import { startEndpointReadinessWatcher } from "../endpoint-readiness-watcher.service";
import type { DurableJob } from "./jobs";
import type { DurableDispatcher } from "./types";

// Runs the job in-process as a detached promise. Its state lives only in a
// stack frame, so an api restart abandons it and leaves the build step
// stuck - that is precisely the behaviour the durable adapter exists to fix.
// It is preserved here on purpose: with no engine configured the console
// behaves exactly as it always has, and clearing the config rolls back to it.
export const inlineDurableDispatcher: DurableDispatcher = {
  kind: DURABLE_DISPATCHER_KIND.inline,

  dispatch(job: DurableJob): Promise<void> {
    switch (job.kind) {
      case DURABLE_JOB_KIND["endpoint-readiness"]:
        startEndpointReadinessWatcher(job.payload);
        return Promise.resolve();
      case DURABLE_JOB_KIND["cluster-bootstrap-watch"]:
        // No in-process equivalent: the watch's whole value is surviving an
        // api restart across a bootstrap that can run many minutes, which is
        // exactly what "inline" cannot do. Bootstrap progress still lands in
        // clusterBootstrapEventsRepository and the console doctor panel
        // either way - only the durable stall-watch is unavailable without
        // an engine configured.
        console.info(
          "[durable-dispatcher] cluster-bootstrap-watch has no inline fallback; configure DURATON_ENGINE_URL to enable it",
          { hostClusterId: job.payload.hostClusterId },
        );
        return Promise.resolve();
      default: {
        const exhaustive: never = job;
        throw new Error(`unhandled durable job kind: ${String(exhaustive)}`);
      }
    }
  },
};
