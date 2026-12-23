// In-vCluster ExternalName Service that points at the host-side CNPG
// <cluster>-rw Service. vCluster CoreDNS doesn't reach into host
// namespaces by default; the ExternalName CNAME chain bridges the gap.

import type { V1Service } from "@kubernetes/client-node";
import { SERVICE_OWNERSHIP_LABEL } from "../managed-kinds";

export type PostgresExternalServiceInput = {
  managedServiceId: string;
  organizationId: string;
  organizationSlug: string;
  projectSlug: string;
  // The vCluster-side namespace tenant apps live in. Default "default"
  // matches where service synth places Deployments today.
  vclusterNamespace: string;
  // Service name as it appears INSIDE the vCluster. By convention this
  // matches the CR name (`${projectSlug}-${slug}`) so the DATABASE_URL
  // can be a bare hostname.
  serviceName: string;
  // Host-side namespace + CNPG cluster name. Always `<org>-vcluster` and
  // the CR's metadata.name respectively.
  hostNamespace: string;
  hostClusterName: string;
};

const POSTGRES_PORT = 5432;

export function synthesizePostgresExternalName(
  input: PostgresExternalServiceInput,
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
        "app.kubernetes.io/component": "postgres",
        [SERVICE_OWNERSHIP_LABEL]: input.managedServiceId,
        "stackberth.dev/org-id": input.organizationId,
        "stackberth.dev/org-slug": input.organizationSlug,
        "stackberth.dev/project-slug": input.projectSlug,
      },
    },
    spec: {
      type: "ExternalName",
      externalName: `${input.hostClusterName}-rw.${input.hostNamespace}.svc.cluster.local`,
      ports: [
        {
          port: POSTGRES_PORT,
          targetPort: POSTGRES_PORT,
          protocol: "TCP",
          name: "postgres",
        },
      ],
    },
  };
}
