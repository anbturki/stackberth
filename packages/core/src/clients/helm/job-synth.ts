import type { V1Job } from "@kubernetes/client-node";
import {
  ADDON_FIELD_MANAGER,
  ADDON_INSTALLER_NAMESPACE,
  ADDON_INSTALLER_SA,
  HELM_RUNNER_IMAGE,
  JOB_ACTIVE_DEADLINE_SECONDS,
  JOB_TTL_SECONDS_AFTER_FINISHED,
} from "./constants";
import { extrasSecretName, valuesSecretName } from "./secrets";

const ADDON_INSTALLER_LABEL = {
  "stackberth.dev/component": "addon-installer",
};
const VALUES_VOLUME = "values";
const EXTRAS_VOLUME = "extras";

export type HelmInstallInput = {
  jobName: string;
  releaseName: string;
  namespace: string;
  chartRepo: string;
  chartName: string;
  chartVersion: string;
  values: Record<string, unknown>;
  // Optional manifests applied after the Helm install. waitFor (if set) is
  // passed verbatim to `kubectl wait` between the Helm apply and the extras
  // apply; required for CRs that depend on a webhook readying up.
  extra?: {
    yaml: string;
    waitFor?: string;
  };
};

export type HelmUninstallInput = {
  jobName: string;
  namespace: string;
  releaseLabel: string;
};

// Each non-trivial step the Job runs gets wrapped with `stage <name> "<cmd>"`
// so the addon reconciler can tail logs and parse `>>>STAGE:<name>:<status>:
// <unix>:<duration_s>[:msg]` into host_cluster_addon_event rows. Status is
// `start` on entry, `end` on success, `error` on non-zero exit (which also
// terminates the script).
const STAGE_RUNNER = [
  "stage() {",
  "  name=$1; shift",
  "  t_start=$(date +%s)",
  '  printf ">>>STAGE:%s:start:%s\\n" "$name" "$t_start"',
  '  if sh -c "$*"; then',
  "    t_end=$(date +%s)",
  '    printf ">>>STAGE:%s:end:%s:%s\\n" "$name" "$t_end" "$((t_end - t_start))"',
  "  else",
  "    rc=$?",
  "    t_end=$(date +%s)",
  '    printf ">>>STAGE:%s:error:%s:%s:exit=%s\\n" "$name" "$t_end" "$((t_end - t_start))" "$rc" >&2',
  "    exit $rc",
  "  fi",
  "}",
].join("\n");

export function synthesizeInstallJob(input: HelmInstallInput): V1Job {
  // `helm template --namespace` stamps each namespaced object's own namespace
  // into its metadata (release namespace for most, but charts like cert-manager
  // also render leader-election RBAC into kube-system). The apply must NOT pin
  // `-n <namespace>`: kubectl rejects any object whose embedded namespace
  // differs from the flag, so a single hard-coded -n breaks every multi-
  // namespace chart. No flag = each object lands in its stamped namespace,
  // which is exactly what `helm install` does.
  const helmTemplateApply = [
    "helm template",
    shellEscape(input.releaseName),
    `upstream/${shellEscape(input.chartName)}`,
    `--version ${shellEscape(input.chartVersion)}`,
    `--namespace ${shellEscape(input.namespace)}`,
    "--include-crds",
    "-f /values/values.yaml",
    `| kubectl apply --server-side --force-conflicts --field-manager=${ADDON_FIELD_MANAGER} -f -`,
  ].join(" ");
  const lines = [
    "set -eu",
    STAGE_RUNNER,
    `stage repo-add ${shq(`helm repo add upstream ${shellEscape(input.chartRepo)}`)}`,
    `stage repo-update ${shq("helm repo update upstream")}`,
    `stage render-apply ${shq(helmTemplateApply)}`,
  ];
  if (input.extra) {
    if (input.extra.waitFor) {
      lines.push(
        `stage wait-extras ${shq(retried(`kubectl wait ${input.extra.waitFor}`))}`,
      );
    }
    lines.push(
      `stage apply-extras ${shq(`kubectl apply --server-side --force-conflicts --field-manager=${ADDON_FIELD_MANAGER} -f /extras/extras.yaml`)}`,
    );
  }
  return synthesizeHelmJob({
    jobName: input.jobName,
    script: lines.join("\n"),
    mountValuesSecret: valuesSecretName(input.jobName),
    mountExtrasSecret: input.extra
      ? extrasSecretName(input.jobName)
      : undefined,
  });
}

export function synthesizeUninstallJob(input: HelmUninstallInput): V1Job {
  const label = shellEscape(input.releaseLabel);
  const ns = shellEscape(input.namespace);
  const lines = [
    "set -eu",
    STAGE_RUNNER,
    `stage delete-namespaced ${shq(`kubectl delete all,cm,secret,sa,role,rolebinding,ingress,networkpolicy,pvc,job,cronjob -l ${label} -n ${ns} --ignore-not-found --timeout=120s`)}`,
    `stage delete-cluster-scoped ${shq(`kubectl delete clusterrole,clusterrolebinding -l ${label} --ignore-not-found --timeout=120s`)}`,
    `stage delete-crds ${shq(`kubectl delete crd -l ${label} --ignore-not-found --timeout=120s`)}`,
    `stage delete-namespace ${shq(`kubectl delete namespace ${ns} --ignore-not-found --timeout=120s --wait=false`)}`,
  ];
  return synthesizeHelmJob({
    jobName: input.jobName,
    script: lines.join("\n"),
  });
}

function synthesizeHelmJob(input: {
  jobName: string;
  script: string;
  mountValuesSecret?: string;
  mountExtrasSecret?: string;
}): V1Job {
  const volumes: { name: string; secret: { secretName: string } }[] = [];
  const volumeMounts: { name: string; mountPath: string; readOnly: true }[] =
    [];
  if (input.mountValuesSecret) {
    volumes.push({
      name: VALUES_VOLUME,
      secret: { secretName: input.mountValuesSecret },
    });
    volumeMounts.push({
      name: VALUES_VOLUME,
      mountPath: "/values",
      readOnly: true,
    });
  }
  if (input.mountExtrasSecret) {
    volumes.push({
      name: EXTRAS_VOLUME,
      secret: { secretName: input.mountExtrasSecret },
    });
    volumeMounts.push({
      name: EXTRAS_VOLUME,
      mountPath: "/extras",
      readOnly: true,
    });
  }
  return {
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: {
      name: input.jobName,
      namespace: ADDON_INSTALLER_NAMESPACE,
      labels: ADDON_INSTALLER_LABEL,
    },
    spec: {
      backoffLimit: 0,
      ttlSecondsAfterFinished: JOB_TTL_SECONDS_AFTER_FINISHED,
      activeDeadlineSeconds: JOB_ACTIVE_DEADLINE_SECONDS,
      template: {
        metadata: { labels: ADDON_INSTALLER_LABEL },
        spec: {
          restartPolicy: "Never",
          serviceAccountName: ADDON_INSTALLER_SA,
          automountServiceAccountToken: true,
          containers: [
            {
              name: "runner",
              image: HELM_RUNNER_IMAGE,
              command: ["sh", "-c"],
              args: [input.script],
              volumeMounts,
              securityContext: {
                allowPrivilegeEscalation: false,
                capabilities: { drop: ["ALL"] },
              },
              resources: {
                requests: { cpu: "100m", memory: "256Mi" },
                limits: { memory: "512Mi" },
              },
            },
          ],
          volumes,
        },
      },
    },
  };
}

// Wrap a built shell command (which may itself contain single-quoted args)
// in a single-quoted string for `stage <name> '<cmd>'`. Inner single quotes
// are sh-escaped as `'\''`.
// The Job runs with backoffLimit 0, so a single non-zero exit permanently fails
// the addon - and for a REQUIRED addon that surfaces to the operator as a red
// "failed" on an install that was actually fine. `kubectl wait` is the one stage
// that fails for reasons unrelated to the chart: it gives up if its watch drops
// or the object churns while a Deployment is mid-rollout, which is exactly when
// we call it. Retrying in-pod is cheaper than re-running the whole install, and
// each attempt still carries the caller's own --timeout.
//
// Written as an inline loop, not a shell function: `stage` runs its command via
// `sh -c`, a fresh shell that would not inherit one.
const WAIT_ATTEMPTS = 3;
const WAIT_RETRY_SLEEP_SECONDS = 5;

function retried(command: string): string {
  return [
    "n=1;",
    `until ${command}; do`,
    `  [ "$n" -ge ${WAIT_ATTEMPTS} ] && exit 1;`,
    "  n=$((n+1));",
    `  echo "wait failed, retry $n/${WAIT_ATTEMPTS}" >&2;`,
    `  sleep ${WAIT_RETRY_SLEEP_SECONDS};`,
    "done",
  ].join(" ");
}

function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// Single-quote wrap defends against unexpected metacharacters in caller-
// supplied chart coords without depending on upstream validators.
function shellEscape(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
