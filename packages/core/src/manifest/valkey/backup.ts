import type { V1CronJob, V1Secret } from "@kubernetes/client-node";
import { SERVICE_OWNERSHIP_LABEL } from "../managed-kinds";
import { valkeyAuthSecretName } from "./synthesize";
import {
  VALKEY_BACKUP_CRONJOB_SUFFIX,
  VALKEY_BACKUP_SECRET_SUFFIX,
  type ValkeyBackupInput,
} from "./types";

function backupLabels(input: ValkeyBackupInput): Record<string, string> {
  return {
    "app.kubernetes.io/name": input.name,
    "app.kubernetes.io/managed-by": "stackberth-console",
    "app.kubernetes.io/component": "valkey-backup",
    [SERVICE_OWNERSHIP_LABEL]: input.managedServiceId,
    "stackberth.dev/org-id": input.organizationId,
    "stackberth.dev/org-slug": input.organizationSlug,
    "stackberth.dev/project-slug": input.projectSlug,
  };
}

export function valkeyBackupSecretName(name: string): string {
  return `${name}${VALKEY_BACKUP_SECRET_SUFFIX}`;
}

export function valkeyBackupCronJobName(name: string): string {
  return `${name}${VALKEY_BACKUP_CRONJOB_SUFFIX}`;
}

export function synthesizeValkeyBackupSecret(
  input: ValkeyBackupInput,
): V1Secret {
  return {
    apiVersion: "v1",
    kind: "Secret",
    type: "Opaque",
    metadata: {
      name: valkeyBackupSecretName(input.name),
      namespace: input.namespace,
      labels: backupLabels(input),
    },
    data: {
      access_key_id: encode(input.credentials.accessKeyId),
      secret_access_key: encode(input.credentials.secretAccessKey),
      endpoint: encode(input.credentials.endpoint),
      bucket: encode(input.credentials.bucket),
    },
  };
}

const DUMP_SCRIPT = [
  "set -eu",
  'valkey-cli -h "$VALKEY_HOST" -p "$VALKEY_PORT" -a "$VALKEY_AUTH" --no-auth-warning --rdb /backup/dump.rdb',
  "ls -lh /backup/dump.rdb",
].join("\n");

// $KEY_PREFIX comes from backupLabels(); $BUCKET/$ENDPOINT/$AWS_* from the
// backup R2 Secret. Object key buries the snapshot under
// <org>/<project>/<service>/<ISO-Z>.rdb so buckets can later be split per tenant.
const UPLOAD_SCRIPT = [
  "set -eu",
  "STAMP=$(date -u +%FT%H%M%SZ)",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: shell variable expansion, not a JS template literal
  'aws --endpoint-url "$ENDPOINT" s3 cp /backup/dump.rdb "s3://$BUCKET/$KEY_PREFIX/${STAMP}.rdb"',
].join("\n");

const RESTRICTED_CONTAINER_SECURITY = {
  allowPrivilegeEscalation: false,
  capabilities: { drop: ["ALL"] },
  seccompProfile: { type: "RuntimeDefault" },
};

export function synthesizeValkeyBackupCronJob(
  input: ValkeyBackupInput,
): V1CronJob {
  const labels = backupLabels(input);
  const authSecret = valkeyAuthSecretName(input.name);
  const r2Secret = valkeyBackupSecretName(input.name);
  const keyPrefix = `${input.organizationSlug}/${input.projectSlug}/${input.slug}`;

  return {
    apiVersion: "batch/v1",
    kind: "CronJob",
    metadata: {
      name: valkeyBackupCronJobName(input.name),
      namespace: input.namespace,
      labels,
    },
    spec: {
      schedule: input.schedule,
      // Forbid prevents the next tick from queueing while a long dump is
      // still uploading; doubled load on a tiny tenant Valkey is worse
      // than a missed snapshot.
      concurrencyPolicy: "Forbid",
      successfulJobsHistoryLimit: 3,
      failedJobsHistoryLimit: 3,
      jobTemplate: {
        metadata: { labels },
        spec: {
          backoffLimit: 1,
          template: {
            metadata: { labels },
            spec: {
              restartPolicy: "OnFailure",
              volumes: [{ name: "backup", emptyDir: {} }],
              initContainers: [
                {
                  name: "dump",
                  image: "valkey/valkey:8-alpine",
                  imagePullPolicy: "IfNotPresent",
                  command: ["sh", "-c", DUMP_SCRIPT],
                  env: [
                    { name: "VALKEY_HOST", value: input.name },
                    { name: "VALKEY_PORT", value: "6379" },
                    {
                      name: "VALKEY_AUTH",
                      valueFrom: {
                        secretKeyRef: { name: authSecret, key: "password" },
                      },
                    },
                  ],
                  volumeMounts: [{ name: "backup", mountPath: "/backup" }],
                  securityContext: RESTRICTED_CONTAINER_SECURITY,
                },
              ],
              containers: [
                {
                  name: "upload",
                  image: "amazon/aws-cli:2.18.18",
                  imagePullPolicy: "IfNotPresent",
                  command: ["sh", "-c", UPLOAD_SCRIPT],
                  env: [
                    { name: "KEY_PREFIX", value: keyPrefix },
                    {
                      name: "AWS_ACCESS_KEY_ID",
                      valueFrom: {
                        secretKeyRef: { name: r2Secret, key: "access_key_id" },
                      },
                    },
                    {
                      name: "AWS_SECRET_ACCESS_KEY",
                      valueFrom: {
                        secretKeyRef: {
                          name: r2Secret,
                          key: "secret_access_key",
                        },
                      },
                    },
                    {
                      name: "ENDPOINT",
                      valueFrom: {
                        secretKeyRef: { name: r2Secret, key: "endpoint" },
                      },
                    },
                    {
                      name: "BUCKET",
                      valueFrom: {
                        secretKeyRef: { name: r2Secret, key: "bucket" },
                      },
                    },
                    // R2 ignores region but aws-cli requires it set.
                    { name: "AWS_DEFAULT_REGION", value: "auto" },
                  ],
                  volumeMounts: [{ name: "backup", mountPath: "/backup" }],
                  securityContext: RESTRICTED_CONTAINER_SECURITY,
                },
              ],
            },
          },
        },
      },
    },
  };
}

function encode(s: string): string {
  return Buffer.from(s, "utf-8").toString("base64");
}
