import { config } from "@aliturki/stackberth-common/config";
import {
  createDuratonDispatcher,
  type DuratonDispatcherConfig,
} from "./duraton";
import { inlineDurableDispatcher } from "./inline";
import type { DurableDispatcher } from "./types";

const LOG_PREFIX = "[durable-dispatcher]";

let cached: DurableDispatcher | null = null;

// Both halves are required. An engine URL with no key cannot authenticate,
// and dispatching into a 401 on every job would lose the work while looking
// configured, so a half-set config resolves to inline rather than duraton.
function readDuratonConfig(): DuratonDispatcherConfig | null {
  const engineUrl = config.DURATON_ENGINE_URL;
  const apiKey = config.DURATON_API_KEY;
  if (!engineUrl || !apiKey) return null;
  return { engineUrl, apiKey, app: config.DURATON_APP };
}

// Selection edge: which adapter runs is data, read once from config presence.
// There is no switch on the kind here because the kind is derived rather than
// supplied - a third adapter has to state its own selection condition in this
// function anyway, so an exhaustive switch would guard nothing.
export function getDurableDispatcher(): DurableDispatcher {
  if (cached) return cached;

  const duraton = readDuratonConfig();
  cached = duraton ? createDuratonDispatcher(duraton) : inlineDurableDispatcher;

  console.info(`${LOG_PREFIX} resolved`, { kind: cached.kind });
  return cached;
}

export { mirrorBootstrapEvent } from "./bootstrap-mirror";
export type {
  ClusterBootstrapWatchPayload,
  DurableJob,
  EndpointReadinessPayload,
} from "./jobs";
export type { DurableDispatcher } from "./types";
