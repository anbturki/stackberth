// Map CNPG `Cluster.status.phase` to our managed_service.status enum.
// Phase strings are verified against the upstream constants in
// cloudnative-pg/api/v1/cluster_types.go. Plain
// string equality, not an operator enum: any value off this list is
// treated as in-progress.

import { MANAGED_SERVICE_STATUS } from "@aliturki/stackberth-common/schemas";
import type { CnpgClusterStatus } from "./types";

const HEALTHY_PHASE = "Cluster in healthy state";

const FAILED_PHASES = new Set<string>([
  "Cluster is unrecoverable and needs manual intervention",
  "Cluster has incomplete or invalid image catalog",
  "Cluster cannot proceed to reconciliation due to an unknown plugin being required",
  "Cluster cannot proceed to reconciliation due to an error while interacting with plugins",
  "Unable to create required cluster objects",
  "Cluster cannot execute instance online upgrade due to missing architecture binary",
]);

export type PostgresStateProjection = {
  status:
    | typeof MANAGED_SERVICE_STATUS.SYNCING
    | typeof MANAGED_SERVICE_STATUS.HEALTHY
    | typeof MANAGED_SERVICE_STATUS.FAILED;
  message: string | null;
};

export function derivePostgresState(
  status: CnpgClusterStatus | undefined,
): PostgresStateProjection {
  const phase = status?.phase;
  if (phase === HEALTHY_PHASE) {
    return { status: MANAGED_SERVICE_STATUS.HEALTHY, message: null };
  }
  if (phase && FAILED_PHASES.has(phase)) {
    return {
      status: MANAGED_SERVICE_STATUS.FAILED,
      message: status?.phaseReason ?? phase,
    };
  }
  return {
    status: MANAGED_SERVICE_STATUS.SYNCING,
    message: phase ?? null,
  };
}
