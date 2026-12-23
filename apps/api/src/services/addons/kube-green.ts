import type { AddonInstaller } from "./types";

const CHART_VERSION = "0.7.1";
const RELEASE_NAME = "kube-green";
const NAMESPACE = "kube-green";

// kube-green: the operator + admission webhook that own the kube-green.com
// SleepInfo CRD. A SleepInfo in a namespace suspends/restores that namespace's
// workloads on a cron schedule - the mechanism behind time-based downscale of
// idle dev/staging environments (see @aliturki/stackberth-core/manifest/sleep-info). Chart
// defaults are fine; no per-cluster input. Version pinned to the chart's latest
// release (kube-green/helm-charts `kube-green` 0.7.1).
export const kubeGreenInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://kube-green.github.io/helm-charts",
  chartName: "kube-green",
  chartVersion: CHART_VERSION,
  defaultValues: {},
};
