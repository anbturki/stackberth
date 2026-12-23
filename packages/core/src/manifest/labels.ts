// Shared labels for synthesized service workloads. Keep the set
// stackberth-namespaced + a single source of truth so any future label
// migration is one edit.

import { SERVICE_OWNERSHIP_LABEL } from "./managed-kinds";
import type { ServiceManifestInput } from "./types";

export function serviceLabels(
  input: ServiceManifestInput,
): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.serviceSlug,
    "app.kubernetes.io/managed-by": "stackberth-console",
    [SERVICE_OWNERSHIP_LABEL]: input.serviceId,
    "stackberth.dev/service": input.serviceSlug,
    "stackberth.dev/org-id": input.organizationId,
  };
}

// FROZEN CONTRACT - do not change the key set or values here.
//
// A Deployment's `spec.selector` is IMMUTABLE. Any edit to this function
// changes the selector of every already-deployed service, and Kubernetes
// rejects the apply (422 "field is immutable") - the exact bug that stuck
// every redeploy. Both keys below are immutable per service (slug never
// renames, service-id is the row's cuid), so the output is stable forever
// as long as nobody edits it. To add labels for querying/grouping, add them
// to serviceLabels (the Pod template + object metadata), NEVER here.
//
// applyServiceManifests has a recreate-on-immutable-selector safety net, so a
// violation self-heals - but at the cost of a Deployment delete+recreate
// (rollout gap) for every service. Keep this frozen and that never triggers.
export function selectorLabels(
  input: ServiceManifestInput,
): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.serviceSlug,
    [SERVICE_OWNERSHIP_LABEL]: input.serviceId,
  };
}
