export type AddonExtraManifests = {
  // YAML to kubectl apply after the Helm install succeeds; cluster-scoped or
  // already-namespaced resources only (the apply runs without a default -n).
  yaml: string;
  // Optional kubectl wait expression between Helm and extras. cert-manager
  // for example needs its validating admission webhook ready before any
  // ClusterIssuer can be applied; without this gate the apply races and dies
  // with "no endpoints available for service".
  waitFor?: string;
};

import type { HostClusterRow } from "@aliturki/stackberth-db";

export type AddonPreInstallSecret = {
  name: string;
  namespace: string;
  stringData: Record<string, string>;
};

export type AddonInstaller = {
  // Optional: per-tenant external provisioning that must happen before the
  // chart renders (e.g. zot's R2 bucket + the tenant's signing key). Returns
  // override keys merged into the operator-supplied valuesOverride. Throw a
  // plain Error to abort install with the message surfaced.
  provision?: (hostCluster: HostClusterRow) => Promise<Record<string, unknown>>;
  releaseName: string;
  // app.kubernetes.io/instance=<release>; the uninstall sweep handle.
  releaseLabel: string;
  namespace: string;
  chartRepo: string;
  chartName: string;
  chartVersion: string;
  defaultValues: Record<string, unknown>;
  // Optional: when set, the service uses buildValues(rawOverride) as the
  // raw mergedValues instead of the naive {...defaultValues, ...override}
  // shallow merge. Use when operator-supplied flat keys must be reshaped
  // into the chart's nested layout (e.g. Velero's
  // configuration.backupStorageLocation[0].bucket).
  buildValues?: (
    rawOverride: Record<string, unknown>,
  ) => Record<string, unknown>;
  // Keys stripped from rawValues before persisting to the DB row (and
  // before mounting as the Helm values Secret in the Job). Use for raw
  // credentials the chart never reads directly - they should appear only
  // inside preInstallSecretsTemplate's output.
  secretKeys?: readonly string[];
  // Keys that feed extraManifestsTemplate but are NOT valid chart values.
  // Kept in the persisted row and passed to the templates, but stripped from
  // the values handed to `helm template` - charts that ship a strict
  // values.schema.json (e.g. cert-manager's acmeEmail) reject unknown keys.
  templateInputKeys?: readonly string[];
  // Optional: chart-side install can't express the resource (CR depending on
  // chart-installed CRD + webhook). Throw a plain Error to abort install
  // with the message surfaced to the operator.
  extraManifestsTemplate?: (
    mergedValues: Record<string, unknown>,
  ) => AddonExtraManifests;
  // Optional: Secrets that must exist in the target cluster BEFORE the
  // chart's pods schedule (e.g. a Cloudflare API token referenced via
  // env's secretKeyRef). Receives the raw merged values incl. secretKeys.
  // Throw a plain Error to abort install with the message surfaced.
  preInstallSecretsTemplate?: (
    rawValues: Record<string, unknown>,
  ) => AddonPreInstallSecret[];
};
