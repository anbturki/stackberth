import type { AddonInstaller } from "./types";

const CHART_VERSION = "0.15.0";
const RELEASE_NAME = "keda-add-ons-http";
const NAMESPACE = "keda";

// DoS hardening for the interceptor. The chart leaves
// both timeouts unset, which the interceptor reads as DISABLED: a request with no
// `requestTimeout` can hang forever holding an interceptor slot, and with no
// `readinessTimeout` the interceptor waits indefinitely for a scaled-to-zero
// backend to come up - so a backend that never becomes ready (crash-loop, abuse)
// piles up hung requests (the EDoS amplifier). Finite bounds close both. Values
// are generous enough for legitimate cold starts / long requests but never
// unbounded; tune here. Keys validated against chart 0.15.0 values.yaml
// (interceptor.requestTimeout "Total request lifecycle deadline";
// interceptor.readinessTimeout "Time to wait for the backend to become ready,
// e.g. scale from zero").
const INTERCEPTOR_REQUEST_TIMEOUT = "240s";
const INTERCEPTOR_READINESS_TIMEOUT = "120s";

// KEDA HTTP add-on: interceptor proxy (holds the request, patches 0->1, forwards
// on ready) + operator + scaler, owning the http.keda.sh/v1alpha1 HTTPScaledObject
// CRD. Requires KEDA core (`keda` addon) already installed in this same
// namespace at matching scope - the add-on operator reconciles into KEDA's
// ScaledObject and the two must co-locate. That ordering isn't enforced by the
// addon framework (no dependency field); installing this without core first
// leaves the add-on pods crash-looping until core lands. Version pinned to the
// chart's latest release (kedacore/charts `keda-add-ons-http` 0.15.0).
export const kedaHttpInstaller: AddonInstaller = {
  releaseName: RELEASE_NAME,
  releaseLabel: `app.kubernetes.io/instance=${RELEASE_NAME}`,
  namespace: NAMESPACE,
  chartRepo: "https://kedacore.github.io/charts",
  chartName: "keda-add-ons-http",
  chartVersion: CHART_VERSION,
  defaultValues: {
    interceptor: {
      requestTimeout: INTERCEPTOR_REQUEST_TIMEOUT,
      readinessTimeout: INTERCEPTOR_READINESS_TIMEOUT,
    },
  },
};
