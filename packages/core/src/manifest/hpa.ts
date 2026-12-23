import type { V2HorizontalPodAutoscaler } from "@kubernetes/client-node";
import { serviceLabels } from "./labels";
import type { ServiceManifestInput } from "./types";

export function synthesizeHpa(
  input: ServiceManifestInput,
): V2HorizontalPodAutoscaler | null {
  // Under scale-to-zero, KEDA's HTTPScaledObject owns the Deployment's replica
  // count via its own HPA; a second CPU HPA here would fight it. The service
  // layer already forbids both being enabled, so this is defense in depth.
  if (input.scaleToZero) return null;
  if (!input.autoscaling) return null;
  return {
    apiVersion: "autoscaling/v2",
    kind: "HorizontalPodAutoscaler",
    metadata: {
      name: input.serviceSlug,
      namespace: input.namespace,
      labels: serviceLabels(input),
    },
    spec: {
      scaleTargetRef: {
        apiVersion: "apps/v1",
        kind: "Deployment",
        name: input.serviceSlug,
      },
      minReplicas: input.autoscaling.minReplicas,
      maxReplicas: input.autoscaling.maxReplicas,
      metrics: [
        {
          type: "Resource",
          resource: {
            name: "cpu",
            target: {
              type: "Utilization",
              averageUtilization: input.autoscaling.targetCpuPercent,
            },
          },
        },
      ],
    },
  };
}
