// Canonical GVKs for objects the synth pipeline owns. Single source of
// truth so apply.ts (delete-on-disable) and service.service.hardDelete
// (cleanup loop) can never drift on what counts as a managed kind.

export const MANAGED_KINDS = {
  deployment: { apiVersion: "apps/v1", kind: "Deployment" },
  service: { apiVersion: "v1", kind: "Service" },
  ingress: { apiVersion: "networking.k8s.io/v1", kind: "Ingress" },
  hpa: { apiVersion: "autoscaling/v2", kind: "HorizontalPodAutoscaler" },
  pdb: { apiVersion: "policy/v1", kind: "PodDisruptionBudget" },
  cnpgCluster: { apiVersion: "postgresql.cnpg.io/v1", kind: "Cluster" },
  statefulSet: { apiVersion: "apps/v1", kind: "StatefulSet" },
  configMap: { apiVersion: "v1", kind: "ConfigMap" },
  cronJob: { apiVersion: "batch/v1", kind: "CronJob" },
  networkPolicy: { apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy" },
  ciliumNetworkPolicy: {
    apiVersion: "cilium.io/v2",
    kind: "CiliumNetworkPolicy",
  },
  httpScaledObject: {
    apiVersion: "http.keda.sh/v1alpha1",
    kind: "HTTPScaledObject",
  },
  sleepInfo: { apiVersion: "kube-green.com/v1alpha1", kind: "SleepInfo" },
} as const;

// Label that marks an object as owned by a specific service row. Used
// by the delete-on-disable branches to refuse to touch objects that
// don't carry our service-id (matters once tenants get kubeconfig
// access and can create their own HPAs/PDBs at our naming convention).
export const SERVICE_OWNERSHIP_LABEL = "stackberth.dev/service-id";

export const TEMPLATE_INSTANCE_OWNERSHIP_LABEL =
  "stackberth.dev/template-instance-id";
