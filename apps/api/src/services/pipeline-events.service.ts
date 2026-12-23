// Pipeline state pub/sub keyed by serviceId. Receives notify-ed updates
// from any API replica via PostgreSQL LISTEN and fans them out to local
// SSE subscribers through the EventHub.
//
// Subscribers receive freshly-fetched rows from the DB on each event -
// the notify payload is a "go re-fetch <id>" wake signal, not a delta.
// This keeps the payload small (<200 bytes) and avoids the consistency
// trap of clients applying out-of-order partial updates.

import {
  buildJobsRepository,
  buildStepsRepository,
  getPostgresClient,
  PIPELINE_NOTIFY_CHANNEL,
  type PipelineNotifyPayload,
  serviceDeploysRepository,
} from "@aliturki/stackberth-db";
import { EventHub } from "../lib/event-hub";
import {
  serializeBuildJobWithPipeline,
  serializeDeploy,
} from "../lib/serialize";

export type PipelineEvent =
  | {
      kind: "build_job";
      data: ReturnType<typeof serializeBuildJobWithPipeline>;
    }
  | { kind: "service_deploy"; data: ReturnType<typeof serializeDeploy> };

export const pipelineEvents = new EventHub<PipelineEvent>();

let listenerStarted = false;

// Start the cross-replica LISTEN. Idempotent. Wires the postgres-js
// notify callback to the local EventHub, keyed by serviceId so each
// SSE subscriber only sees events for its own service.
export function startPipelineListener(): void {
  if (listenerStarted) return;
  listenerStarted = true;

  const sql = getPostgresClient();
  void sql.listen(PIPELINE_NOTIFY_CHANNEL, (raw: string) => {
    handleNotify(raw).catch((err) =>
      console.error(
        "[pipeline-events] notify handler failed",
        err instanceof Error ? err.message : err,
      ),
    );
  });
}

async function handleNotify(raw: string): Promise<void> {
  let payload: PipelineNotifyPayload;
  try {
    payload = JSON.parse(raw) as PipelineNotifyPayload;
  } catch {
    return; // malformed; drop
  }
  if (!payload.serviceId) return; // older rows have no serviceId; skip

  // Re-fetch the row cross-org (notify carries no org context). The
  // serviceId chain implicitly gates org ownership at SSE subscribe
  // time (the route's auth + getById guard the serviceId).
  if (payload.kind === "build_job") {
    const row = await buildJobsRepository
      .findAnyById(payload.id)
      .catch(() => null);
    if (!row) return;
    const steps = await buildStepsRepository
      .listByBuild(row.id)
      .catch(() => []);
    pipelineEvents.publish(payload.serviceId, {
      kind: "build_job",
      data: serializeBuildJobWithPipeline(row, steps),
    });
  } else if (payload.kind === "service_deploy") {
    const row = await serviceDeploysRepository
      .findAnyById(payload.id)
      .catch(() => null);
    if (!row) return;
    pipelineEvents.publish(payload.serviceId, {
      kind: "service_deploy",
      data: serializeDeploy(row),
    });
  }
}
