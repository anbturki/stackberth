// Maps a vCluster verify result to persisted ClusterStatus values.
// Shared by cluster.service and cluster-events.service to avoid
// circular imports and duplicated patch-building logic.

import {
  CLUSTER_STATUS,
  type ClusterStatus,
} from "@aliturki/stackberth-common/schemas";
import type { createCluster } from "@aliturki/stackberth-core/intent";
import type {
  ClusterRow,
  UpdateClusterStatusInput,
} from "@aliturki/stackberth-db";

export function nextStatusFromVerify(
  verify: createCluster.ClusterVerifyResult,
): ClusterStatus {
  if (verify.ready) return CLUSTER_STATUS.READY;
  if (
    verify.vclusterApp === "degraded" ||
    verify.vclusterSecurityApp === "degraded"
  ) {
    return CLUSTER_STATUS.FAILED;
  }
  return CLUSTER_STATUS.PROVISIONING;
}

/** Build the status patch from a verify result + current row state. */
export function verifyToPatch(
  verify: createCluster.ClusterVerifyResult,
  row: Pick<ClusterRow, "status" | "readyAt" | "statusMessage">,
): UpdateClusterStatusInput {
  const nextStatus = nextStatusFromVerify(verify);
  return {
    ...(nextStatus !== row.status ? { status: nextStatus } : {}),
    ...(verify.ready && !row.readyAt ? { readyAt: new Date() } : {}),
    ...(verify.ready && row.statusMessage ? { statusMessage: null } : {}),
  };
}
