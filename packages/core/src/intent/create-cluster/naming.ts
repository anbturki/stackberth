// Deterministic resource naming. Pure functions of (orgSlug, clusterSlug).
// All names must be valid Helm release names + K8s resource names:
//   - lowercase alphanum + dash
//   - <= 63 chars
//   - no leading/trailing dash
//
// We compose names as `<orgSlug>-<clusterSlug>` then suffix per kind. Slugs
// are zod-validated upstream (clusterSlugSchema) so escape handling here is
// minimal.

export function helmReleaseName(orgSlug: string, clusterSlug: string): string {
  return `${orgSlug}-${clusterSlug}`;
}

export function hostNamespace(orgSlug: string, clusterSlug: string): string {
  return `${helmReleaseName(orgSlug, clusterSlug)}-vcluster`;
}

export function vclusterApplicationName(
  orgSlug: string,
  clusterSlug: string,
): string {
  return `${helmReleaseName(orgSlug, clusterSlug)}-vcluster`;
}

export function vclusterSecurityApplicationName(
  orgSlug: string,
  clusterSlug: string,
): string {
  return `${helmReleaseName(orgSlug, clusterSlug)}-vcluster-security`;
}

// Name ArgoCD will use to reference this vCluster from Application
// destination.name. Also the name of the host-side cluster Secret.
export function argocdClusterName(
  orgSlug: string,
  clusterSlug: string,
): string {
  return helmReleaseName(orgSlug, clusterSlug);
}

export function argocdClusterSecretName(
  orgSlug: string,
  clusterSlug: string,
): string {
  return `cluster-${helmReleaseName(orgSlug, clusterSlug)}`;
}

// vcluster operator writes the in-vCluster kubeconfig to this Secret in
// the host ns (see vcluster.yaml controlPlane.statefulSet defaults).
export function vclusterKubeconfigSecretName(
  orgSlug: string,
  clusterSlug: string,
): string {
  return `vc-${helmReleaseName(orgSlug, clusterSlug)}`;
}
