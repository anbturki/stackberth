import { config } from "@aliturki/stackberth-common/config";
import type {
  BootstrapEventStatus,
  BootstrapStage,
} from "@aliturki/stackberth-common/schemas";
import { createClient } from "@duraton/sdk/client";
import { errorMessage } from "../../lib/errors";

const LOG_PREFIX = "[durable-bootstrap-mirror]";

let client: ReturnType<typeof createClient> | null = null;

function getClient(): ReturnType<typeof createClient> | null {
  if (client) return client;
  const engineUrl = config.DURATON_ENGINE_URL;
  const apiKey = config.DURATON_API_KEY;
  if (!engineUrl || !apiKey) return null;
  client = createClient({ engineUrl, apiKey });
  return client;
}

// Scoped per cluster so concurrent bootstraps never cross-wake each other's
// watch run - a shared event name would let cluster B's progress satisfy
// cluster A's waitForEvent.
export function bootstrapWatchEventName(hostClusterId: string): string {
  return `cluster.bootstrap.progress.${hostClusterId}`;
}

// Fire-and-forget: a running cluster-bootstrap-watch workflow (if any) reacts
// to this via step.waitForEvent. clusterBootstrapEventsRepository is still the
// system of record for progress - this only wakes the live watch faster than
// its own timeout would. No engine configured, or a transport failure,
// degrades to nothing: no operator-visible data is lost, only the nudge.
export async function mirrorBootstrapEvent(input: {
  hostClusterId: string;
  stage: BootstrapStage;
  status: BootstrapEventStatus;
  message?: string | null;
}): Promise<void> {
  const c = getClient();
  if (!c) return;
  try {
    await c.events.send({
      name: bootstrapWatchEventName(input.hostClusterId),
      app: config.DURATON_APP,
      data: {
        stage: input.stage,
        status: input.status,
        message: input.message ?? null,
      },
    });
  } catch (err) {
    console.error(
      `${LOG_PREFIX} mirror failed`,
      { hostClusterId: input.hostClusterId, stage: input.stage },
      errorMessage(err),
    );
  }
}
