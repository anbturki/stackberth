import type {
  V1ConfigMap,
  V1PersistentVolumeClaim,
  V1Secret,
  V1Service,
  V1StatefulSet,
} from "@kubernetes/client-node";
import { SERVICE_OWNERSHIP_LABEL } from "../managed-kinds";
import {
  type ManagedValkeyInput,
  VALKEY_AUTH_SECRET_SUFFIX,
  VALKEY_AUTH_VOLUME,
  VALKEY_CONFIG_SUFFIX,
  VALKEY_CONFIG_VOLUME,
  VALKEY_DATA_VOLUME,
  VALKEY_PORT,
} from "./types";

function valkeyLabels(input: ManagedValkeyInput): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.name,
    "app.kubernetes.io/managed-by": "stackberth-console",
    "app.kubernetes.io/component": "valkey",
    [SERVICE_OWNERSHIP_LABEL]: input.managedServiceId,
    "stackberth.dev/org-id": input.organizationId,
    "stackberth.dev/org-slug": input.organizationSlug,
    "stackberth.dev/project-slug": input.projectSlug,
  };
}

function selectorLabels(input: ManagedValkeyInput): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.name,
    "app.kubernetes.io/component": "valkey",
  };
}

export function valkeyAuthSecretName(name: string): string {
  return `${name}${VALKEY_AUTH_SECRET_SUFFIX}`;
}

export function valkeyConfigMapName(name: string): string {
  return `${name}${VALKEY_CONFIG_SUFFIX}`;
}

export function synthesizeValkeySecret(input: ManagedValkeyInput): V1Secret {
  return {
    apiVersion: "v1",
    kind: "Secret",
    type: "Opaque",
    metadata: {
      name: valkeyAuthSecretName(input.name),
      namespace: input.namespace,
      labels: valkeyLabels(input),
    },
    data: {
      password: Buffer.from(input.password, "utf-8").toString("base64"),
    },
  };
}

// RDB-only persistence (AOF deferred). A separate CronJob does the
// RDB-to-S3 backup; the save directives here are the defaults that match what the
// backup runner expects to find on disk.
const VALKEY_CONF = [
  "bind 0.0.0.0",
  "protected-mode yes",
  "port 6379",
  "dir /data",
  "save 900 1",
  "save 300 10",
  "save 60 10000",
  "appendonly no",
  "rdbcompression yes",
  "rdbchecksum yes",
  "stop-writes-on-bgsave-error yes",
].join("\n");

export function synthesizeValkeyConfigMap(
  input: ManagedValkeyInput,
): V1ConfigMap {
  return {
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: {
      name: valkeyConfigMapName(input.name),
      namespace: input.namespace,
      labels: valkeyLabels(input),
    },
    data: {
      "valkey.conf": `${VALKEY_CONF}\n`,
    },
  };
}

export function synthesizeValkeyService(input: ManagedValkeyInput): V1Service {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: input.name,
      namespace: input.namespace,
      labels: valkeyLabels(input),
    },
    spec: {
      type: "ClusterIP",
      selector: selectorLabels(input),
      ports: [
        {
          name: "valkey",
          port: VALKEY_PORT,
          targetPort: VALKEY_PORT,
          protocol: "TCP",
        },
      ],
    },
  };
}

export function synthesizeValkeyStatefulSet(
  input: ManagedValkeyInput,
): V1StatefulSet {
  const labels = valkeyLabels(input);
  const selector = selectorLabels(input);
  // Memory request == limit: tenant namespaces enforce
  // maxLimitRequestRatio.memory=1 at admission (namespace-guardrails).
  const requests = {
    cpu: input.resources.requestsCpu,
    memory: input.resources.limitsMemory,
  };
  const limits: { cpu?: string; memory: string } = {
    memory: input.resources.limitsMemory,
  };
  if (input.resources.limitsCpu) limits.cpu = input.resources.limitsCpu;

  const pvcSpec: V1PersistentVolumeClaim[] = [
    {
      metadata: { name: VALKEY_DATA_VOLUME },
      spec: {
        accessModes: ["ReadWriteOnce"],
        resources: { requests: { storage: input.storageSize } },
        ...(input.storageClass ? { storageClassName: input.storageClass } : {}),
      },
    },
  ];

  // valkey-server reads --requirepass from CLI; sourcing from a file
  // keeps the password out of `ps`. The shell wrapper is the canonical
  // pattern (Bitnami chart does the same).
  const startCmd = [
    "sh",
    "-c",
    'exec valkey-server /etc/valkey/valkey.conf --requirepass "$(cat /etc/valkey-auth/password)"',
  ];

  return {
    apiVersion: "apps/v1",
    kind: "StatefulSet",
    metadata: {
      name: input.name,
      namespace: input.namespace,
      labels,
    },
    spec: {
      serviceName: input.name,
      replicas: 1,
      selector: { matchLabels: selector },
      template: {
        metadata: { labels },
        spec: {
          containers: [
            {
              name: "valkey",
              image: input.image,
              imagePullPolicy: "IfNotPresent",
              command: startCmd,
              ports: [
                {
                  name: "valkey",
                  containerPort: VALKEY_PORT,
                  protocol: "TCP",
                },
              ],
              env: [
                {
                  name: "REDISCLI_AUTH",
                  valueFrom: {
                    secretKeyRef: {
                      name: valkeyAuthSecretName(input.name),
                      key: "password",
                    },
                  },
                },
              ],
              resources: { requests, limits },
              volumeMounts: [
                { name: VALKEY_DATA_VOLUME, mountPath: "/data" },
                {
                  name: VALKEY_AUTH_VOLUME,
                  mountPath: "/etc/valkey-auth",
                  readOnly: true,
                },
                {
                  name: VALKEY_CONFIG_VOLUME,
                  mountPath: "/etc/valkey",
                  readOnly: true,
                },
              ],
              readinessProbe: {
                exec: {
                  command: [
                    "sh",
                    "-c",
                    'valkey-cli -a "$REDISCLI_AUTH" --no-auth-warning ping | grep -q PONG',
                  ],
                },
                initialDelaySeconds: 5,
                periodSeconds: 5,
                timeoutSeconds: 3,
                failureThreshold: 6,
              },
              livenessProbe: {
                exec: {
                  command: [
                    "sh",
                    "-c",
                    'valkey-cli -a "$REDISCLI_AUTH" --no-auth-warning ping | grep -q PONG',
                  ],
                },
                initialDelaySeconds: 30,
                periodSeconds: 10,
                timeoutSeconds: 3,
                failureThreshold: 3,
              },
              securityContext: {
                allowPrivilegeEscalation: false,
                capabilities: { drop: ["ALL"] },
                seccompProfile: { type: "RuntimeDefault" },
              },
            },
          ],
          volumes: [
            {
              name: VALKEY_AUTH_VOLUME,
              secret: {
                secretName: valkeyAuthSecretName(input.name),
                defaultMode: 0o400,
              },
            },
            {
              name: VALKEY_CONFIG_VOLUME,
              configMap: { name: valkeyConfigMapName(input.name) },
            },
          ],
        },
      },
      volumeClaimTemplates: pvcSpec,
    },
  };
}

export type ValkeyExternalServiceInput = {
  managedServiceId: string;
  organizationId: string;
  organizationSlug: string;
  projectSlug: string;
  vclusterNamespace: string;
  // Service name as it appears INSIDE the vCluster. Matches the host
  // Service name so REDIS_URL can be a bare hostname.
  serviceName: string;
  hostNamespace: string;
  hostServiceName: string;
};

export function synthesizeValkeyExternalName(
  input: ValkeyExternalServiceInput,
): V1Service {
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: {
      name: input.serviceName,
      namespace: input.vclusterNamespace,
      labels: {
        "app.kubernetes.io/name": input.serviceName,
        "app.kubernetes.io/managed-by": "stackberth-console",
        "app.kubernetes.io/component": "valkey",
        [SERVICE_OWNERSHIP_LABEL]: input.managedServiceId,
        "stackberth.dev/org-id": input.organizationId,
        "stackberth.dev/org-slug": input.organizationSlug,
        "stackberth.dev/project-slug": input.projectSlug,
      },
    },
    spec: {
      type: "ExternalName",
      externalName: `${input.hostServiceName}.${input.hostNamespace}.svc.cluster.local`,
      ports: [
        {
          port: VALKEY_PORT,
          targetPort: VALKEY_PORT,
          protocol: "TCP",
          name: "valkey",
        },
      ],
    },
  };
}
