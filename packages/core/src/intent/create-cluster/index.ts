// CreateCluster intent. Split into plan/apply/verify.
//
// One vCluster per call. Idempotent: re-running with the same inputs
// finishes the missing parts without rolling back partial state.

export {
  applyCreateCluster,
  type CreateClusterApplyResult,
} from "./apply";
export {
  argocdClusterName,
  argocdClusterSecretName,
  helmReleaseName,
  hostNamespace,
} from "./naming";
export { type CreateClusterPlan, planCreateCluster } from "./plan";
export {
  type ClusterVerifyResult,
  verifyCreateCluster,
} from "./verify";
