// k8s SDK wrapper. Pure: takes a kubeconfig in, returns typed methods out.
// No caching, no DB, no scheduling.

// Re-export the upstream Deployment type so callers in apps/api don't
// take a direct @kubernetes/client-node dep just to receive watch events.
export type {
  KubernetesObject,
  V1Deployment,
  V1Node,
  V1Pod,
} from "@kubernetes/client-node";
export {
  apply,
  deleteObject,
  getObject,
  STACKBERTH_FIELD_MANAGER,
} from "./apply";
export {
  type BuildPrimitivesInput,
  buildPrimitiveManifests,
  ensureBuildPrimitives,
} from "./build-primitives";
export {
  buildApiServerProxyKubeconfig,
  buildTunnelAccessKubeconfig,
  createK8sClient,
  type K8sClient,
  loadHostKubeconfig,
  loadKubeconfigFromBase64,
  loadKubeconfigFromFile,
  loadKubeconfigFromYaml,
} from "./client";
export {
  buildCloudflaredManifests,
  CLOUDFLARED_NAMESPACE,
  type CloudflaredConnectorStatus,
  type CloudflaredInput,
  ensureCloudflared,
  readCloudflaredStatus,
  removeCloudflared,
} from "./cloudflared";
export { isRolloutSettled, readDeployment } from "./deployments";
export { listNamespacedEvents } from "./events";
export { withExtraHeaders } from "./extra-headers";
export {
  type BuildKitJobInput,
  buildBuildkitJob,
  createBuildJob,
  createBuildSecret,
  deleteBuildJob,
  deleteBuildSecret,
  getBuildJobOutcome,
  getBuildJobPod,
  isInternalRegistryRef,
  type JobOutcome,
} from "./jobs";
export {
  buildKrrJob,
  buildKrrRbacManifests,
  KRR_FIELD_MANAGER,
  KRR_JSON_END,
  KRR_JSON_START,
  KRR_NAMESPACE,
} from "./krr-job";
export {
  KRR_RESOURCE_NAMES,
  KRR_SEVERITIES,
  KRR_WORKLOAD_KINDS,
  type KrrAllocations,
  type KrrObject,
  type KrrRecommendation,
  type KrrRecommendationValue,
  type KrrResourceName,
  type KrrResourceRecommendation,
  type KrrResourceScan,
  type KrrResult,
  type KrrSeverity,
  type KrrWorkloadKind,
  parseKrrReport,
} from "./krr-result";
export {
  cleanupKrrScanJob,
  createKrrScanJob,
  ensureKrrRbac,
  getKrrJobStatus,
  type KrrJobState,
  type KrrJobStatus,
  readKrrReport,
} from "./krr-run";
export {
  type PodContainerUsage,
  type PodUsage,
  readPodMetrics,
} from "./metrics";
export { ensureNamespace, listNamespaces } from "./namespaces";
export {
  deleteNode,
  isControlPlaneNode,
  listNodes,
  nodeExternalIp,
  nodeInternalIps,
} from "./nodes";
export { listNamespacedPersistentVolumeClaims } from "./persistent-volume-claims";
export {
  listPersistentVolumes,
  patchReclaimPolicy,
} from "./persistent-volumes";
export {
  deleteNamespacedPod,
  listNamespacedPods,
  listPodEvents,
  readPodLogTail,
  streamPodLogs,
} from "./pods";
export {
  type CreateHostClusterClientRegistryInput,
  createHostClusterClientRegistry,
  type HostClusterClientRegistry,
  type HostClusterKubeconfigSource,
} from "./registry";
export {
  CAPACITY_FIELD_MANAGER,
  type PodResizeResources,
  resizePodContainer,
} from "./resize";
export { listNamespacedResourceQuotas } from "./resource-quotas";
export type * from "./types";
export {
  type WatchByGVKOptions,
  type WatchEventType,
  watchByGVK,
  watchDeployments,
  watchNodes,
} from "./watch";
