// Synthesize a ClusterIP Service for a managed-build service. Routes
// in-cluster traffic from the Ingress to the Pod. NodePort/LoadBalancer
// shapes aren't needed - the Ingress controller handles external
// traffic.

import type { V1Service } from "@kubernetes/client-node";
import { selectorLabels, serviceLabels } from "./labels";
import type { ServiceManifestInput } from "./types";

export function synthesizeService(input: ServiceManifestInput): V1Service {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: input.serviceSlug,
      namespace: input.namespace,
      labels: serviceLabels(input),
    },
    spec: {
      type: "ClusterIP",
      selector: selectorLabels(input),
      ports: [
        {
          name: "http",
          port: 80,
          targetPort: input.port,
          protocol: "TCP",
        },
      ],
    },
  };
}
