import { NETWORK_SCOPES } from "@aliturki/stackberth-common/schemas";
import type { KubernetesObject } from "@kubernetes/client-node";
import type { K8sClient } from "../clients/k8s";
import {
  apply,
  deleteObject,
  ensureNamespace,
  getObject,
} from "../clients/k8s";
import { synthesizeDeployment } from "./deployment";
import { synthesizeHpa } from "./hpa";
import {
  interceptorExternalNameSvcName,
  synthesizeHttpScaledObject,
  synthesizeInterceptorExternalName,
} from "./http-scaled-object";
import { synthesizeIngress } from "./ingress";
import { selectorLabels } from "./labels";
import { MANAGED_KINDS, SERVICE_OWNERSHIP_LABEL } from "./managed-kinds";
import { synthesizePdb } from "./pdb";
import { synthesizeEnvSecret } from "./secret";
import { synthesizeService } from "./service";
import type { ServiceManifestInput } from "./types";
import {
  synthesizeWorkspaceReachNp,
  workspaceReachNpName,
} from "./workspace-reach-np";

export type AppliedManifests = {
  envSecretApplied: boolean;
  ingressApplied: boolean;
  hpaApplied: boolean;
  pdbApplied: boolean;
  workspaceReachApplied: boolean;
  scaleToZeroApplied: boolean;
};

export async function applyServiceManifests(
  vcluster: K8sClient,
  input: ServiceManifestInput,
): Promise<AppliedManifests> {
  await ensureNamespace(vcluster, input.namespace);

  // Secret before Deployment so the first pod schedule finds envFrom.
  const secret = synthesizeEnvSecret(input);
  if (secret) await apply(vcluster, secret);

  await applyDeployment(vcluster, synthesizeDeployment(input), input);
  await apply(vcluster, synthesizeService(input));

  // Scale-to-zero pair (public + scaleToZero only): the ExternalName bridge
  // into the KEDA interceptor and the HTTPScaledObject. Applied before the
  // Ingress so its backend Service exists; pruned (delete-if-owned) when the
  // flag is off so a toggle-off removes both and the Ingress reverts.
  await applyOrDeleteIfOwned(
    vcluster,
    synthesizeInterceptorExternalName(input),
    MANAGED_KINDS.service,
    input,
    interceptorExternalNameSvcName(input.serviceSlug),
  );
  const scaleToZeroApplied = await applyOrDeleteIfOwned(
    vcluster,
    synthesizeHttpScaledObject(input),
    MANAGED_KINDS.httpScaledObject,
    input,
    input.serviceSlug,
  );

  const ingressApplied = await applyOrDeleteIfOwned(
    vcluster,
    synthesizeIngress(input),
    MANAGED_KINDS.ingress,
    input,
    input.serviceSlug,
  );
  const hpaApplied = await applyOrDeleteIfOwned(
    vcluster,
    synthesizeHpa(input),
    MANAGED_KINDS.hpa,
    input,
    input.serviceSlug,
  );
  const pdbApplied = await applyOrDeleteIfOwned(
    vcluster,
    synthesizePdb(input),
    MANAGED_KINDS.pdb,
    input,
    input.serviceSlug,
  );

  // Workspace reach: an ingress-only NetworkPolicy selecting this service's
  // pods, opening them to same-org namespaces. Applied only for workspace
  // scope; pruned (delete-if-owned) for public/project so a scope downgrade
  // closes the cross-project reach.
  const reachNp =
    input.networkScope === NETWORK_SCOPES.WORKSPACE
      ? synthesizeWorkspaceReachNp({
          namespace: input.namespace,
          name: workspaceReachNpName(input.serviceSlug),
          podSelector: selectorLabels(input),
          orgId: input.organizationId,
        })
      : null;
  const workspaceReachApplied = await applyOrDeleteIfOwned(
    vcluster,
    reachNp,
    MANAGED_KINDS.networkPolicy,
    input,
    workspaceReachNpName(input.serviceSlug),
  );

  return {
    envSecretApplied: secret !== null,
    ingressApplied,
    hpaApplied,
    pdbApplied,
    workspaceReachApplied,
    scaleToZeroApplied,
  };
}

// A Deployment's spec.selector is immutable. If a prior deploy created it
// with a different selector (e.g. an older label scheme), SSA fails 422 and
// every redeploy stays stuck. Recreate it: delete, wait for the API to drop
// the object, then re-apply. One-time per service; brief rollout gap.
async function applyDeployment(
  vcluster: K8sClient,
  deployment: KubernetesObject,
  input: ServiceManifestInput,
): Promise<void> {
  try {
    await apply(vcluster, deployment);
    return;
  } catch (err) {
    if (!isImmutableSelectorError(err)) throw err;
  }
  const ref = {
    ...MANAGED_KINDS.deployment,
    name: input.serviceSlug,
    namespace: input.namespace,
  };
  await deleteObject(vcluster, ref);
  for (let i = 0; i < 30 && (await getObject(vcluster, ref)); i++) {
    await sleep(1000);
  }
  await apply(vcluster, deployment);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isImmutableSelectorError(err: unknown): boolean {
  const text = errorText(err).toLowerCase();
  return text.includes("spec.selector") && text.includes("immutable");
}

function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const e = err as { message?: unknown; body?: unknown };
    const parts: string[] = [];
    if (typeof e.message === "string") parts.push(e.message);
    if (typeof e.body === "string") parts.push(e.body);
    else if (e.body) parts.push(JSON.stringify(e.body));
    if (parts.length) return parts.join(" ");
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

// SSA the synthesized object when present; when null, delete any
// existing object at the same name but only if it carries our
// ownership label. Prevents the synth pipeline from silently
// deleting a tenant-owned object that happens to share our naming
// convention (matters when tenants get kubeconfig access).
async function applyOrDeleteIfOwned(
  vcluster: K8sClient,
  synthesized: KubernetesObject | null,
  gvk: { apiVersion: string; kind: string },
  input: ServiceManifestInput,
  objectName: string,
): Promise<boolean> {
  if (synthesized) {
    await apply(vcluster, synthesized);
    return true;
  }
  const existing = await getObject(vcluster, {
    ...gvk,
    name: objectName,
    namespace: input.namespace,
  });
  if (!existing) return false;
  const ownerId = existing.metadata?.labels?.[SERVICE_OWNERSHIP_LABEL];
  if (ownerId !== input.serviceId) return false;
  await deleteObject(vcluster, {
    ...gvk,
    name: objectName,
    namespace: input.namespace,
  });
  return false;
}
