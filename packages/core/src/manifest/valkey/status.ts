// Map a Valkey StatefulSet status to our managed_service.status enum.
// HEALTHY when readyReplicas equals spec.replicas (and >= 1); SYNCING
// otherwise. Never auto-FAILED: FAILED is only set at apply-error time
// (mirrors the gentleness of the postgres state mapper).

import { MANAGED_SERVICE_STATUS } from "@aliturki/stackberth-common/schemas";
import type { ValkeyStatefulSetSnapshot, ValkeyStateProjection } from "./types";

export function deriveValkeyState(
  snapshot: ValkeyStatefulSetSnapshot,
): ValkeyStateProjection {
  const desired = snapshot.spec?.replicas ?? 1;
  const ready = snapshot.status?.readyReplicas ?? 0;
  if (desired >= 1 && ready === desired) {
    return { status: MANAGED_SERVICE_STATUS.HEALTHY, message: null };
  }
  return {
    status: MANAGED_SERVICE_STATUS.SYNCING,
    message: `${ready}/${desired} ready`,
  };
}
