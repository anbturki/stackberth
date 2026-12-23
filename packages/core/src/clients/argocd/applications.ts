// CRUD over ArgoCD Application CRs in the `argocd` namespace.

import { apply, deleteObject, getObject } from "../k8s/apply";
import type { K8sClient } from "../k8s/client";
import {
  APPLICATION_API_VERSION,
  type Application,
  ARGOCD_NAMESPACE,
} from "./types";

export async function upsertApplication(
  client: K8sClient,
  app: Application,
): Promise<Application> {
  const normalised: Application = {
    ...app,
    apiVersion: APPLICATION_API_VERSION,
    kind: "Application",
    metadata: {
      ...app.metadata,
      namespace: app.metadata.namespace ?? ARGOCD_NAMESPACE,
    },
  };
  return (await apply(client, normalised)) as Application;
}

export async function getApplication(
  client: K8sClient,
  name: string,
): Promise<Application | null> {
  return getObject<Application>(client, {
    apiVersion: APPLICATION_API_VERSION,
    kind: "Application",
    name,
    namespace: ARGOCD_NAMESPACE,
  });
}

export async function deleteApplication(
  client: K8sClient,
  name: string,
): Promise<{ deleted: boolean }> {
  return deleteObject(client, {
    apiVersion: APPLICATION_API_VERSION,
    kind: "Application",
    name,
    namespace: ARGOCD_NAMESPACE,
  });
}
