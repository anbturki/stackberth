import type { AddonInstaller } from "./types";

const CHART_VERSION = "2.20.1";
const RELEASE_NAME = "keda";
const NAMESPACE = "keda";

// KEDA core: the operator + metrics apiserver + admission webhooks that own the
// keda.sh CRDs (ScaledObject, etc.). Prerequisite for the `keda-http` add-on,
// which must land in this same namespace. Chart defaults are fine for the
// scale-to-zero use case; no per-cluster input. Version pinned to the chart's
// latest stable (kedacore/charts `keda` 2.20.1).
export const kedaInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://kedacore.github.io/charts",
  chartName: "keda",
  chartVersion: CHART_VERSION,
  defaultValues: {},
};
