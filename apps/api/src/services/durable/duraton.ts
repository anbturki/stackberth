import { DURABLE_DISPATCHER_KIND } from "@aliturki/stackberth-common/constants";
import { createClient } from "@duraton/sdk/client";
import { errorMessage } from "../../lib/errors";
import { inlineDurableDispatcher } from "./inline";
import { type DurableJob, durableJobKey } from "./jobs";
import type { DurableDispatcher } from "./types";

const LOG_PREFIX = "[durable-dispatcher]";

export type DuratonDispatcherConfig = {
  engineUrl: string;
  apiKey: string;
  app: string;
};

// Hands the job to the engine as an event and returns. The engine owns
// running it to completion, retrying failed steps, and resuming it after an
// api restart. The event name is the job kind, which is also the workflow
// name, so there is no second mapping table to keep in sync.
//
// A transport failure degrades to the inline dispatcher instead of
// propagating: an unreachable engine must never be worse than having no
// engine at all. Running the work twice is safe - every activity a job drives
// is idempotent - and dedupeId stops an engine-side retry of an event that
// did land from opening a second run for the same build.
export function createDuratonDispatcher(
  config: DuratonDispatcherConfig,
): DurableDispatcher {
  const client = createClient({
    engineUrl: config.engineUrl,
    apiKey: config.apiKey,
  });

  return {
    kind: DURABLE_DISPATCHER_KIND.duraton,

    async dispatch(job: DurableJob): Promise<void> {
      try {
        await client.events.send({
          name: job.kind,
          app: config.app,
          data: job.payload,
          dedupeId: durableJobKey(job),
        });
      } catch (err: unknown) {
        console.error(
          `${LOG_PREFIX} engine dispatch failed, falling back to inline`,
          { key: durableJobKey(job) },
          errorMessage(err),
        );
        await inlineDurableDispatcher.dispatch(job);
      }
    },
  };
}
