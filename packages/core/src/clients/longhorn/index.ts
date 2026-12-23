// Minimal Longhorn Volume CR client: list by host namespace (via the
// embedded kubernetesStatus.namespace) and force-delete (strip finalizers
// then delete). Used by cluster teardown to clean up volumes left behind
// by faulted PVs whose finalizers would otherwise block deletion.

export type { LonghornVolume } from "./types";
export { forceDeleteVolume, listVolumesByNamespace } from "./volumes";
