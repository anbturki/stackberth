import { config } from "@aliturki/stackberth-common/config";
import { connect } from "@duraton/sdk";
import { clusterBootstrapWatchWorkflow } from "./workflows/cluster-bootstrap-watch.workflow";
import { clusterDoctorSweepWorkflow } from "./workflows/cluster-doctor-sweep.workflow";
import { endpointReadinessWorkflow } from "./workflows/endpoint-readiness.workflow";

const LOG_PREFIX = "[durable-runner]";

type RunnerHandle = { close: () => void };

let handle: RunnerHandle | null = null;

// Dials the engine over an outbound WebSocket and serves this app's
// workflows. Outbound-only matters here: the api sits on EC2 host networking
// behind a tunnel with no inbound route the engine could reach.
//
// No-ops when the engine is unconfigured, which is the same condition that
// selects the inline dispatcher - so the two halves cannot disagree about
// whether durable execution is on.
export function startDurableRunner(): void {
  if (handle) return;

  const engineUrl = config.DURATON_ENGINE_URL;
  const apiKey = config.DURATON_API_KEY;
  if (!engineUrl || !apiKey) {
    console.info(`${LOG_PREFIX} disabled (engine url or api key unset)`);
    return;
  }

  handle = connect({
    engineUrl,
    apiKey,
    app: config.DURATON_APP,
    workflows: [
      endpointReadinessWorkflow,
      clusterBootstrapWatchWorkflow,
      clusterDoctorSweepWorkflow,
    ],
  });

  console.info(`${LOG_PREFIX} connected`, { app: config.DURATON_APP });
}

export function stopDurableRunner(): void {
  handle?.close();
  handle = null;
}
