import { apply } from "../k8s/apply";
import type { K8sClient } from "../k8s/client";
import { ADDON_INSTALLER_NAMESPACE } from "./constants";

export function valuesSecretName(jobName: string): string {
  return `${jobName}-values`;
}

export function extrasSecretName(jobName: string): string {
  return `${jobName}-extras`;
}

export async function applyValuesSecret(
  client: K8sClient,
  jobName: string,
  values: Record<string, unknown>,
): Promise<void> {
  // JSON is valid YAML, so Helm's -f flag eats it without a yaml lib here.
  await apply(client, {
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: valuesSecretName(jobName),
      namespace: ADDON_INSTALLER_NAMESPACE,
    },
    stringData: { "values.yaml": JSON.stringify(values) },
  });
}

export async function applyExtrasSecret(
  client: K8sClient,
  jobName: string,
  yaml: string,
): Promise<void> {
  await apply(client, {
    apiVersion: "v1",
    kind: "Secret",
    metadata: {
      name: extrasSecretName(jobName),
      namespace: ADDON_INSTALLER_NAMESPACE,
    },
    stringData: { "extras.yaml": yaml },
  });
}
