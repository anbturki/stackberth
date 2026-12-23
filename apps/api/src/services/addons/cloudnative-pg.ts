import { CNPG_SYSTEM_NAMESPACE } from "@aliturki/stackberth-common/constants";
import type { AddonInstaller } from "./types";

// CloudNativePG operator: reconciles tenant `Cluster` CRs into Postgres
// StatefulSets. Chart 0.29.0 ships operator appVersion 1.30.0
// (https://cloudnative-pg.io/charts, index.yaml).
const CHART_VERSION = "0.29.0";
const RELEASE_NAME = "cloudnative-pg";

export const cloudnativePgInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: CNPG_SYSTEM_NAMESPACE,
  chartRepo: "https://cloudnative-pg.io/charts",
  chartName: "cloudnative-pg",
  chartVersion: CHART_VERSION,
  defaultValues: {},
};
