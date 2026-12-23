// Synthesize a Deployment for a managed-build service. Output mirrors
// the base-service Helm chart shape so the K8s objects feel native to
// operators who already know that chart.
//
// Pure function: no DB, no K8s API. Caller applies the result.

import type {
  V1Deployment,
  V1EnvFromSource,
  V1EnvVar,
  V1Probe,
} from "@kubernetes/client-node";
import { selectorLabels, serviceLabels } from "./labels";
import { REGISTRY_PULL_SECRET_NAME } from "./pull-secret";
import {
  envSecretName,
  type ProbeShape,
  type ServiceManifestInput,
} from "./types";

export const DEFAULT_REQUESTS_CPU = "50m";
export const DEFAULT_LIMITS_MEMORY = "512Mi";
export const DEFAULT_REPLICAS = 1;
export const DEFAULT_HPA_TARGET_CPU = 70;

const DEFAULT_LIVENESS: Required<
  Omit<ProbeShape, "path" | "successThreshold">
> = {
  initialDelaySeconds: 15,
  periodSeconds: 10,
  timeoutSeconds: 3,
  failureThreshold: 3,
};

const DEFAULT_READINESS: Required<
  Omit<ProbeShape, "path" | "successThreshold">
> = {
  initialDelaySeconds: 2,
  periodSeconds: 5,
  timeoutSeconds: 3,
  failureThreshold: 6,
};

function renderEnv(env: Record<string, string> | undefined): V1EnvVar[] {
  if (!env) return [];
  return Object.entries(env).map(([name, value]) => ({ name, value }));
}

function renderProbe(
  port: number,
  shape: ProbeShape | undefined,
  defaults: Required<Omit<ProbeShape, "path" | "successThreshold">>,
): V1Probe {
  const merged = { ...defaults, ...(shape ?? {}) };
  const base: V1Probe = {
    initialDelaySeconds: merged.initialDelaySeconds,
    periodSeconds: merged.periodSeconds,
    timeoutSeconds: merged.timeoutSeconds,
    failureThreshold: merged.failureThreshold,
  };
  if (shape?.successThreshold !== undefined) {
    base.successThreshold = shape.successThreshold;
  }
  if (shape?.path) {
    return { ...base, httpGet: { path: shape.path, port } };
  }
  return { ...base, tcpSocket: { port } };
}

export function synthesizeDeployment(
  input: ServiceManifestInput,
): V1Deployment {
  const labels = serviceLabels(input);
  const selector = selectorLabels(input);
  // Memory request == limit (Guaranteed on memory): a packed node's worst-case
  // memory is sum(requests) <= allocatable, so it cannot OOM-cascade. The
  // per-service memory input drives the limit; the request tracks it.
  const memory = input.resources?.memory ?? DEFAULT_LIMITS_MEMORY;
  const requests = {
    cpu: input.resources?.cpu ?? DEFAULT_REQUESTS_CPU,
    memory,
  };
  // No CPU limit on app services: lets workloads burst when the node is idle
  // (overcommit-CPU-never-memory). Memory stays Guaranteed (request == limit).
  const limits: { cpu?: string; memory: string } = { memory };

  // envFrom: when the caller hands over an envSecret map, the env
  // Secret synthesizer materializes a Secret with these keys and we
  // mount the whole thing here. The Secret name is deterministic per
  // serviceSlug so re-deploys hit the same object.
  const envFrom: V1EnvFromSource[] = [];
  if (input.envSecret && Object.keys(input.envSecret).length > 0) {
    envFrom.push({ secretRef: { name: envSecretName(input.serviceSlug) } });
  }

  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: input.serviceSlug,
      namespace: input.namespace,
      labels,
    },
    spec: {
      // Paused (spend-cap stop) pins replicas to 0 and wins over every other
      // source - the caller drops autoscaling/scaleToZero so apply prunes the
      // HPA/HTTPScaledObject and nothing scales it back up. Otherwise skip
      // replicas when an autoscaler owns the field (the CPU HPA, or KEDA under
      // scale-to-zero): SSA'ing replicas from stackberth-console would fight the
      // autoscaler on every reapply (field-manager drift).
      ...(input.paused
        ? { replicas: 0 }
        : input.autoscaling || input.scaleToZero
          ? {}
          : { replicas: input.replicas ?? DEFAULT_REPLICAS }),
      selector: { matchLabels: selector },
      template: {
        metadata: { labels },
        spec: {
          // Always reference the platform pull Secret. The
          // pull-secret-reconciler ensures every tenant vCluster has
          // a fresh dockerconfigjson Secret at this name. If a caller
          // also supplies imagePullSecretName, both get listed (k8s
          // tries each on pull).
          imagePullSecrets: [
            { name: REGISTRY_PULL_SECRET_NAME },
            ...(input.imagePullSecretName
              ? [{ name: input.imagePullSecretName }]
              : []),
          ],
          containers: [
            {
              name: input.serviceSlug,
              image: input.imageRef,
              imagePullPolicy: "IfNotPresent",
              ports: [
                {
                  name: "http",
                  containerPort: input.port,
                  protocol: "TCP",
                },
              ],
              env: renderEnv(input.env),
              envFrom: envFrom.length > 0 ? envFrom : undefined,
              resources: { requests, limits },
              readinessProbe: renderProbe(
                input.port,
                input.probes?.readiness,
                DEFAULT_READINESS,
              ),
              livenessProbe: renderProbe(
                input.port,
                input.probes?.liveness,
                DEFAULT_LIVENESS,
              ),
              // vCluster's `default` ns runs PSS `baseline` (not
              // `restricted`, because requiring
              // runAsNonRoot would reject every tenant image with USER
              // root - i.e. most Node/Python defaults). These three
              // fields are baseline-safe AND defense-in-depth - they
              // don't block any tenant image, just block known-bad
              // shapes. runAsNonRoot deliberately NOT set: it would
              // still force non-root regardless of PSS level.
              securityContext: {
                allowPrivilegeEscalation: false,
                capabilities: { drop: ["ALL"] },
                seccompProfile: { type: "RuntimeDefault" },
              },
            },
          ],
        },
      },
    },
  };
}
