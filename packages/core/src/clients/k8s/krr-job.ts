// Robusta KRR right-sizing recommender, run as a one-shot Job. KRR is
// recommend-only (it never applies); the console reads the JSON report and owns
// the write-back (capacity-automation allocate loop). Image, RBAC, and the
// invocation are validated against robusta-dev/krr v1.28.0.

import type {
  KubernetesObject,
  V1ClusterRole,
  V1ClusterRoleBinding,
  V1Job,
  V1ServiceAccount,
} from "@kubernetes/client-node";

export const KRR_FIELD_MANAGER = "stackberth-console-krr";
// Co-located with kube-prometheus-stack so KRR auto-discovers Prometheus via the
// app=kube-prometheus-stack-prometheus service label - no -p URL to drift.
export const KRR_NAMESPACE = "monitoring";
// Google Artifact Registry, per the KRR docs. Pinned; bump deliberately.
const KRR_IMAGE =
  "us-central1-docker.pkg.dev/genuine-flight-317411/devel/krr:v1.28.0";
const KRR_SA = "krr-recommender";
const KRR_CLUSTER_ROLE = "krr-recommender";
const KRR_CLUSTER_ROLE_BINDING = "krr-recommender";
const TTL_SECONDS_AFTER_FINISHED = 300;

// The pod's stdout+stderr merge in the log stream and KRR prints progress lines,
// so --fileoutput writes clean JSON to a file and we bracket a cat of it with
// sentinels; the reader slices exactly the report out of the logs.
export const KRR_JSON_START = "===STACKBERTH-KRR-JSON-START===";
export const KRR_JSON_END = "===STACKBERTH-KRR-JSON-END===";

const LABELS = {
  "app.kubernetes.io/name": "krr-recommender",
  "app.kubernetes.io/part-of": "stackberth-console",
  "app.kubernetes.io/component": "capacity-automation",
} as const;

// SA + cluster-wide read-only RBAC. KRR scans every namespace, so the upstream
// single-namespace Role is widened to a ClusterRole; verbs stay get/list/watch.
// Idempotent - SSA-applied once, then reused across runs.
export function buildKrrRbacManifests(): KubernetesObject[] {
  const serviceAccount: V1ServiceAccount = {
    apiVersion: "v1",
    kind: "ServiceAccount",
    metadata: { name: KRR_SA, namespace: KRR_NAMESPACE, labels: { ...LABELS } },
  };
  const clusterRole: V1ClusterRole = {
    apiVersion: "rbac.authorization.k8s.io/v1",
    kind: "ClusterRole",
    metadata: { name: KRR_CLUSTER_ROLE, labels: { ...LABELS } },
    rules: [
      {
        apiGroups: [""],
        resources: ["pods", "services"],
        verbs: ["get", "list", "watch"],
      },
      {
        apiGroups: ["batch"],
        resources: ["jobs"],
        verbs: ["get", "list", "watch"],
      },
      {
        apiGroups: ["apps"],
        resources: ["deployments", "replicasets", "daemonsets", "statefulsets"],
        verbs: ["get", "list", "watch"],
      },
      {
        apiGroups: ["autoscaling"],
        resources: ["horizontalpodautoscalers"],
        verbs: ["get", "list", "watch"],
      },
    ],
  };
  const clusterRoleBinding: V1ClusterRoleBinding = {
    apiVersion: "rbac.authorization.k8s.io/v1",
    kind: "ClusterRoleBinding",
    metadata: { name: KRR_CLUSTER_ROLE_BINDING, labels: { ...LABELS } },
    roleRef: {
      apiGroup: "rbac.authorization.k8s.io",
      kind: "ClusterRole",
      name: KRR_CLUSTER_ROLE,
    },
    subjects: [
      { kind: "ServiceAccount", name: KRR_SA, namespace: KRR_NAMESPACE },
    ],
  };
  return [serviceAccount, clusterRole, clusterRoleBinding];
}

// One recommend-only run. The krr image (python:3.12-slim) entrypoint is
// `python krr.py simple` - `krr` is NOT on PATH - and sh inherits the image
// WORKDIR where krr.py lives, so the shell wrapper runs it directly. `-q`
// silences the rich greeting/progress on stdout; --fileoutput still writes the
// clean JSON report to the file, which we cat between sentinels to slice it out
// of the merged pod log stream (validated against krr runner.py _process_result).
export function buildKrrJob(jobName: string): V1Job {
  const script = [
    "python krr.py simple -q -f json --fileoutput /tmp/krr.json",
    `echo '${KRR_JSON_START}'`,
    "cat /tmp/krr.json",
    `echo '${KRR_JSON_END}'`,
  ].join("; ");
  return {
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: {
      name: jobName,
      namespace: KRR_NAMESPACE,
      labels: { ...LABELS },
    },
    spec: {
      backoffLimit: 1,
      ttlSecondsAfterFinished: TTL_SECONDS_AFTER_FINISHED,
      template: {
        metadata: { labels: { ...LABELS } },
        spec: {
          restartPolicy: "Never",
          serviceAccountName: KRR_SA,
          containers: [
            {
              name: "krr",
              image: KRR_IMAGE,
              command: ["sh", "-c"],
              args: [script],
              // No caps needed - KRR only reads the API + scrapes Prometheus.
              // readOnlyRootFilesystem is deliberately not set: the python image
              // writes import/matplotlib caches to the rootfs at startup.
              securityContext: {
                allowPrivilegeEscalation: false,
                capabilities: { drop: ["ALL"] },
              },
              volumeMounts: [{ name: "tmp", mountPath: "/tmp" }],
            },
          ],
          volumes: [{ name: "tmp", emptyDir: {} }],
        },
      },
    },
  };
}
