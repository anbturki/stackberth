// Re-export SDK types we use across nodes.ts / apply.ts / etc.
// Intents and routes either consume these directly or map them to the
// canonical shapes in @aliturki/stackberth-common/schemas at the boundary.

export type {
  V1Deployment,
  V1DeploymentStatus,
  V1Ingress,
  V1Namespace,
  V1NamespaceStatus,
  V1Node,
  V1NodeStatus,
} from "@kubernetes/client-node";
