// Runs one KRR right-sizing scan on a host cluster and returns the parsed
// recommendation report. Recommend-only: this never writes to workloads - the
// capacity-automation reconciler consumes the report and owns the
// in-place resize. KRR discovers Prometheus in-cluster via the
// kube-prometheus-stack service label, so no URL is threaded in here.

import { k8s } from "@aliturki/stackberth-core/clients";
import type { HostClusterRow } from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import type { HostClusterK8sClient } from "../lib/host-cluster-registry";
import { getHostClusterRegistry } from "../lib/host-cluster-registry";
import { sleep } from "../lib/sleep";

const POLL_INTERVAL_MS = 5_000;
const MAX_WAIT_MS = 10 * 60 * 1000;

// Job names must be a valid DNS-1123 label; the caller-agnostic suffix keeps
// concurrent runs on one cluster from colliding.
function scanJobName(): string {
  return `krr-scan-${Date.now()}`;
}

export async function runKrrScan(
  hostCluster: HostClusterRow,
): Promise<k8s.KrrResult> {
  const client = await getHostClusterRegistry().get(hostCluster.id);
  const jobName = scanJobName();
  await k8s.ensureKrrRbac(client);
  await k8s.createKrrScanJob(client, jobName);
  try {
    return await waitForReport(client, hostCluster.id, jobName);
  } finally {
    await k8s
      .cleanupKrrScanJob(client, jobName)
      .catch((err: unknown) =>
        console.warn(
          "[krr] cleanup failed",
          hostCluster.id,
          jobName,
          errorMessage(err),
        ),
      );
  }
}

async function waitForReport(
  client: HostClusterK8sClient,
  hostClusterId: string,
  jobName: string,
): Promise<k8s.KrrResult> {
  const deadline = Date.now() + MAX_WAIT_MS;
  while (Date.now() < deadline) {
    const status = await k8s.getKrrJobStatus(client, jobName);
    if (status.state === "succeeded") {
      const report = await k8s.readKrrReport(client, jobName);
      if (!report) {
        throw new Error("KRR scan completed but no report could be read");
      }
      return report;
    }
    if (status.state === "failed") {
      console.error("[krr] scan job failed", hostClusterId, jobName);
      throw new Error("KRR scan failed");
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error("KRR scan timed out");
}
