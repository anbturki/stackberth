import { apply } from "../k8s/apply";
import type { K8sClient } from "../k8s/client";
import { ADDON_INSTALLER_NAMESPACE, ADDON_INSTALLER_SA } from "./constants";

export async function ensureAddonInstallerRbac(
  client: K8sClient,
): Promise<void> {
  await apply(client, {
    apiVersion: "v1",
    kind: "ServiceAccount",
    metadata: {
      name: ADDON_INSTALLER_SA,
      namespace: ADDON_INSTALLER_NAMESPACE,
    },
  });
  // cluster-admin: addons install CRDs + cluster-scoped resources. Scoping
  // tighter requires knowing each chart's full GVK set in advance.
  await apply(client, {
    apiVersion: "rbac.authorization.k8s.io/v1",
    kind: "ClusterRoleBinding",
    metadata: { name: `${ADDON_INSTALLER_SA}-binding` },
    roleRef: {
      apiGroup: "rbac.authorization.k8s.io",
      kind: "ClusterRole",
      name: "cluster-admin",
    },
    subjects: [
      {
        kind: "ServiceAccount",
        name: ADDON_INSTALLER_SA,
        namespace: ADDON_INSTALLER_NAMESPACE,
      },
    ],
  });
}
