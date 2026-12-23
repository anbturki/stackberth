// BuildKit-rootless Job spec generator + thin CRUD wrappers. Each
// in-cluster build is one Pod-per-Job:
//   - initContainer fetches the source into /workspace, either:
//       * `git-clone` (alpine/git) - clones the tenant repo at the target
//         commit using a GitHub App installation token from a Secret, or
//       * `fetch-source` - downloads a tenant-uploaded archive from object
//         storage via a presigned GET URL (mounted from a Secret) and
//         extracts it. Chosen by sourceKind.
//   - main container `buildkit` runs buildctl-daemonless.sh, building
//     from the workspace and pushing to our registry. Auth via a
//     dockerconfigjson Secret mounted into /home/user/.docker.
//
// GC story: the Job is GC'd by ttlSecondsAfterFinished (3600s). The
// per-build Secret carries NO ownerReferences in v1 - the worker
// explicitly deletes the Secret on terminal status. Adding
// owner-refs requires a post-create patch (chicken-egg: Secret must
// exist before Pod can mount it); deferred to a follow-up.

import {
  ARCHIVE_IGNORED_DIRS,
  ARCHIVE_JUNK_DS_STORE,
  ARCHIVE_JUNK_MACOSX_DIR,
  SOURCE_ARCHIVE_FORMAT,
  SOURCE_KIND,
  type SourceArchiveFormat,
} from "@aliturki/stackberth-common/schemas";
import type {
  V1Container,
  V1Job,
  V1Pod,
  V1Volume,
} from "@kubernetes/client-node";
import { isNotFound } from "./apply";
import { BUILD_CPU_REQUEST } from "./build-primitives";
import type { K8sClient } from "./client";

type BuildKitJobCommon = {
  jobName: string;
  namespace: string;
  serviceId: string;
  buildJobId: string;
  dockerfilePath: string;
  buildContext: string;
  buildArgs?: Record<string, string>;
  // Full image ref where the build pushes, e.g.
  // "registry.example.com/<org>/<svc>:<version>".
  registryRef: string;
  // Cache repo ref for --export-cache / --import-cache, typically
  // "registry.example.com/<org>/<svc>/cache".
  registryCacheRef: string;
  // Secret containing dockerconfig + the source credential (git-token or
  // fetch-url). Created by the worker before spawning the Job.
  buildSecretName: string;
  buildkitImage: string;
  // Must name a PriorityClass that exists in the cluster, or the Pod fails admission.
  priorityClassName?: string;
  memoryRequest: string;
  memoryLimit: string;
};

// Discriminated on sourceKind so the synth can't mix git fields into an
// upload build (or vice versa) and TypeScript narrows each branch.
export type BuildKitJobInput =
  | (BuildKitJobCommon & {
      sourceKind: typeof SOURCE_KIND.GIT;
      repoFullName: string;
      branch: string;
      commitSha: string;
      gitCloneImage: string;
    })
  | (BuildKitJobCommon & {
      sourceKind: typeof SOURCE_KIND.UPLOAD;
      archiveFormat: SourceArchiveFormat;
      fetchSourceImage: string;
    });

type GitBuildInput = Extract<
  BuildKitJobInput,
  { sourceKind: typeof SOURCE_KIND.GIT }
>;
type UploadBuildInput = Extract<
  BuildKitJobInput,
  { sourceKind: typeof SOURCE_KIND.UPLOAD }
>;

const TTL_SECONDS_AFTER_FINISHED = 3600;
const WORKSPACE_VOLUME = "workspace";
const DOCKER_CONFIG_VOLUME = "docker-config";
const GIT_TOKEN_VOLUME = "git-token";
const FETCH_URL_VOLUME = "fetch-url";
const BUILDKIT_STATE_VOLUME = "buildkit-state";

// POSIX single-quote escaping: wrap in single quotes, replace every
// `'` with `'\''`. Keys are validated to /^[A-Za-z_][A-Za-z0-9_]*$/
// upstream so they don't need escaping; values are arbitrary tenant
// input (could contain spaces, $, `, newlines, quotes) and MUST be
// escaped to survive the `sh -c` script that wraps buildctl.
function shellSingleQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function renderBuildArgs(args: Record<string, string> | undefined): string[] {
  if (!args) return [];
  // Sort for deterministic command output (easier log diffing across
  // builds) and to keep the script byte-identical when no inputs change.
  return Object.keys(args)
    .sort()
    .map((k) => `--opt build-arg:${k}=${shellSingleQuote(args[k] as string)}`);
}

// Treat any `*.svc.cluster.local:<port>` ref as plain-HTTP. The in-cluster
// zot Service has no TLS terminator; only the public CF Tunnel path does.
// Pushing to the internal Service avoids CF's 100MB request body cap, but
// BuildKit defaults to HTTPS - this flag tells it to fall back to HTTP for
// the specific registry hosts that match.
export function isInternalRegistryRef(ref: string): boolean {
  return /^[^/]*\.svc\.cluster\.local:\d+\//.test(ref);
}

function buildctlScript(input: BuildKitJobInput): string {
  const insecure = isInternalRegistryRef(input.registryRef)
    ? ",registry.insecure=true"
    : "";
  const extraArgs = [
    `--opt filename=${shellSingleQuote(input.dockerfilePath)}`,
    ...renderBuildArgs(input.buildArgs),
  ];
  const sourceEcho =
    input.sourceKind === SOURCE_KIND.GIT
      ? `echo ${shellSingleQuote(`>>> commit: ${input.commitSha}`)}`
      : "echo '>>> source: uploaded archive'";
  return [
    "set -euo pipefail",
    "echo '>>> Stackberth build start'",
    sourceEcho,
    `echo '>>> image:  ${input.registryRef}'`,
    "buildctl-daemonless.sh build \\",
    "  --frontend dockerfile.v0 \\",
    `  --local context=/workspace/${shellSingleQuote(input.buildContext)} \\`,
    "  --local dockerfile=/workspace \\",
    `  ${extraArgs.join(" \\\n  ")} \\`,
    // oci-mediatypes=true: required by zot v2 with distSpecVersion 1.1.1.
    // Without it, BuildKit writes Docker Schema 2 manifests
    // (application/vnd.docker.distribution.manifest.v2+json) and zot
    // returns HTTP 415 Unsupported Media Type on the manifest PUT.
    // Verified against zot v2.1.17 manifest API + buildctl output flags
    // (https://github.com/moby/buildkit/blob/master/docs/registry.md).
    `  --output type=image,name=${input.registryRef},push=true,oci-mediatypes=true${insecure} \\`,
    `  --export-cache type=registry,ref=${input.registryCacheRef},mode=max,oci-mediatypes=true${insecure} \\`,
    `  --import-cache type=registry,ref=${input.registryCacheRef}${insecure}`,
    "echo '>>> Stackberth build done'",
  ].join("\n");
}

// Clone the tenant repo at the target SHA into /workspace using a GitHub
// App installation token mounted from the per-build Secret.
function gitCloneInitContainer(input: GitBuildInput): V1Container {
  return {
    name: "git-clone",
    image: input.gitCloneImage,
    command: ["sh", "-c"],
    args: [
      [
        "set -euo pipefail",
        // Passed per command, so the token never lands in .git/config: that file
        // is inside the build context the tenant's Dockerfile can read.
        "GIT_AUTH=$(printf 'x-access-token:%s' \"$(cat /var/run/secrets/git/token)\" | base64 | tr -d '\\n')",
        'GIT_HEADER="http.https://github.com/.extraheader=AUTHORIZATION: basic $GIT_AUTH"',
        // K8s EmptyDir mounts root-owned; runAsUser=1000 makes git's
        // safe.directory check (CVE-2022-24765 mitigation) reject
        // /workspace on every operation after clone. The container has no
        // writable HOME, so `git config --global` can't persist; use
        // per-command `-c safe.directory=/workspace` instead.
        // Clone shallow at the target SHA. --no-tags avoids pulling the
        // entire history; we just need the tree at commitSha. repoFullName is
        // constrained to GitHub's owner/repo charset by repoFullNameSchema, so
        // it carries no shell metacharacters into this unquoted URL; branch and
        // commitSha are quoted defensively.
        `git -c safe.directory=/workspace -c "$GIT_HEADER" clone --depth=1 --no-tags --branch=${shellSingleQuote(input.branch)} https://github.com/${input.repoFullName}.git /workspace`,
        "cd /workspace",
        `git -c safe.directory=/workspace -c "$GIT_HEADER" fetch --depth=1 origin ${shellSingleQuote(input.commitSha)} || true`,
        `git -c safe.directory=/workspace checkout ${shellSingleQuote(input.commitSha)} || true`,
      ].join("\n"),
    ],
    volumeMounts: [
      { name: WORKSPACE_VOLUME, mountPath: "/workspace" },
      {
        name: GIT_TOKEN_VOLUME,
        mountPath: "/var/run/secrets/git",
        readOnly: true,
      },
    ],
    securityContext: {
      allowPrivilegeEscalation: false,
      capabilities: { drop: ["ALL"] },
      readOnlyRootFilesystem: false,
    },
  };
}

// Download a tenant-uploaded archive from object storage (presigned GET
// URL mounted from the per-build Secret) and extract it into /workspace.
// Reuses the alpine/git base image: it ships ca-certificates + busybox
// wget/tar/unzip, so the step runs as the rootless user with no apk/root.
function fetchSourceInitContainer(input: UploadBuildInput): V1Container {
  const extract =
    input.archiveFormat === SOURCE_ARCHIVE_FORMAT.ZIP
      ? "unzip -q /tmp/src.archive -d /workspace"
      : "tar -xzf /tmp/src.archive -C /workspace";
  return {
    name: "fetch-source",
    image: input.fetchSourceImage,
    command: ["sh", "-c"],
    args: [
      [
        "set -euo pipefail",
        "FETCH_URL=$(cat /var/run/secrets/fetch/url)",
        "echo '>>> fetching uploaded source archive'",
        // Quote the URL: the presigned query string contains & and =.
        'wget -q -O /tmp/src.archive "$FETCH_URL"',
        "echo '>>> extracting source'",
        extract,
        "cd /workspace",
        // macOS Finder "Compress" adds a __MACOSX/ sibling (and .DS_Store
        // litter); drop both before the single-wrapper-dir check below, or
        // the extra top-level entry defeats the count and the Dockerfile
        // stays nested. Markers shared with the upload inspector so build +
        // detection agree (@aliturki/stackberth-common ARCHIVE_JUNK_*).
        `rm -rf ${ARCHIVE_JUNK_MACOSX_DIR}`,
        `find . -name ${ARCHIVE_JUNK_DS_STORE} -delete 2>/dev/null || true`,
        // Drop regenerated/VCS dirs (node_modules, .git) at any depth: they
        // bloat the context and can ship wrong-arch binaries the build is
        // meant to produce. Same set as the upload inspector so detected
        // paths match what the build sees (@aliturki/stackberth-common ARCHIVE_IGNORED_DIRS).
        ...ARCHIVE_IGNORED_DIRS.map(
          (d) =>
            `find . -type d -name ${d} -prune -exec rm -rf {} + 2>/dev/null || true`,
        ),
        // Tenants often zip the folder itself (Finder "Compress",
        // `zip -r app app/`), wrapping everything in one top-level dir.
        // Lift it so the Dockerfile lands at /workspace root (buildContext=".").
        'if [ "$(ls -A | wc -l)" -eq 1 ]; then',
        "  only=$(ls -A)",
        '  if [ -d "$only" ]; then',
        '    mv "$only"/* ./ 2>/dev/null || true',
        '    mv "$only"/.[!.]* ./ 2>/dev/null || true',
        '    rmdir "$only" 2>/dev/null || true',
        "  fi",
        "fi",
        "echo '>>> source ready'",
      ].join("\n"),
    ],
    volumeMounts: [
      { name: WORKSPACE_VOLUME, mountPath: "/workspace" },
      {
        name: FETCH_URL_VOLUME,
        mountPath: "/var/run/secrets/fetch",
        readOnly: true,
      },
    ],
    securityContext: {
      allowPrivilegeEscalation: false,
      capabilities: { drop: ["ALL"] },
      readOnlyRootFilesystem: false,
    },
  };
}

// The source credential volume differs by kind: git mounts the install
// token, upload mounts the presigned fetch URL. Both come from the same
// per-build Secret.
function sourceCredentialVolume(input: BuildKitJobInput): V1Volume {
  if (input.sourceKind === SOURCE_KIND.GIT) {
    return {
      name: GIT_TOKEN_VOLUME,
      secret: {
        secretName: input.buildSecretName,
        items: [{ key: "git-token", path: "token" }],
      },
    };
  }
  return {
    name: FETCH_URL_VOLUME,
    secret: {
      secretName: input.buildSecretName,
      items: [{ key: "fetch-url", path: "url" }],
    },
  };
}

export function buildBuildkitJob(input: BuildKitJobInput): V1Job {
  const sourceInit =
    input.sourceKind === SOURCE_KIND.GIT
      ? gitCloneInitContainer(input)
      : fetchSourceInitContainer(input);
  return {
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: {
      name: input.jobName,
      namespace: input.namespace,
      labels: {
        "stackberth.dev/service": input.serviceId,
        "stackberth.dev/build-job": input.buildJobId,
        "stackberth.dev/component": "build",
      },
    },
    spec: {
      backoffLimit: 0, // builds either pass on first try or fail; no retries
      ttlSecondsAfterFinished: TTL_SECONDS_AFTER_FINISHED,
      template: {
        metadata: {
          labels: {
            "stackberth.dev/service": input.serviceId,
            "stackberth.dev/build-job": input.buildJobId,
            "stackberth.dev/component": "build",
          },
        },
        spec: {
          restartPolicy: "Never",
          automountServiceAccountToken: false,
          ...(input.priorityClassName
            ? { priorityClassName: input.priorityClassName }
            : {}),
          securityContext: {
            runAsUser: 1000,
            runAsGroup: 1000,
            fsGroup: 1000,
            seccompProfile: { type: "RuntimeDefault" },
          },
          initContainers: [sourceInit],
          containers: [
            {
              name: "buildkit",
              image: input.buildkitImage,
              command: ["sh", "-c"],
              args: [buildctlScript(input)],
              env: [
                // BuildKit rootless needs this to skip seccomp/apparmor
                // setup that requires host privileges.
                {
                  name: "BUILDKITD_FLAGS",
                  value: "--oci-worker-no-process-sandbox",
                },
                // buildctl-daemonless.sh reads .docker/config.json for
                // registry auth.
                { name: "DOCKER_CONFIG", value: "/home/user/.docker" },
              ],
              volumeMounts: [
                { name: WORKSPACE_VOLUME, mountPath: "/workspace" },
                {
                  name: DOCKER_CONFIG_VOLUME,
                  mountPath: "/home/user/.docker",
                  readOnly: true,
                },
                // Per upstream pod.rootless.yaml + job.rootless.yaml: the
                // Dockerfile declares VOLUME /home/user/.local/share/buildkit
                // but the default VOLUME is mounted nosuid/nodev on some
                // hosts (e.g. Google COS) which breaks rootless. Mount an
                // explicit emptyDir to override.
                {
                  name: BUILDKIT_STATE_VOLUME,
                  mountPath: "/home/user/.local/share/buildkit",
                },
              ],
              securityContext: {
                // Rootless BuildKit constraints (per upstream
                // moby/buildkit/examples/kubernetes/pod.rootless.yaml):
                // - allowPrivilegeEscalation MUST default to true so
                //   setuid-root newuidmap/newgidmap can elevate.
                // - capabilities MUST NOT be dropped to ALL: an empty
                //   bounding set defeats setuid-root execve - the
                //   exec'd binary gets permitted = file_caps & bounding
                //   = empty, so newuidmap exits EPERM despite the
                //   setuid bit. Upstream leaves capabilities unset.
                // - seccompProfile Unconfined: RuntimeDefault blocks
                //   some syscalls rootless needs (K8s >= 1.19).
                // - appArmorProfile Unconfined: on Ubuntu 24.04
                //   RuntimeDefault denies rootlesskit's user-namespace
                //   creation; complemented by the host sysctl
                //   kernel.apparmor_restrict_unprivileged_userns=0
                //   set by the node-sysctl DaemonSet (K8s >= 1.30 for
                //   appArmorProfile field).
                seccompProfile: { type: "Unconfined" },
                appArmorProfile: { type: "Unconfined" },
              },
              resources: {
                requests: {
                  cpu: BUILD_CPU_REQUEST,
                  memory: input.memoryRequest,
                },
                limits: { memory: input.memoryLimit },
              },
            },
          ],
          volumes: [
            { name: WORKSPACE_VOLUME, emptyDir: {} },
            { name: BUILDKIT_STATE_VOLUME, emptyDir: {} },
            {
              name: DOCKER_CONFIG_VOLUME,
              secret: {
                secretName: input.buildSecretName,
                items: [{ key: "dockerconfig", path: "config.json" }],
              },
            },
            sourceCredentialVolume(input),
          ],
        },
      },
    },
  };
}

export async function createBuildJob(
  client: K8sClient,
  namespace: string,
  job: V1Job,
): Promise<V1Job> {
  return client.batch.createNamespacedJob({ namespace, body: job });
}

export async function deleteBuildJob(
  client: K8sClient,
  namespace: string,
  name: string,
): Promise<void> {
  // propagationPolicy=Background means the API returns immediately and
  // the Pod is GC'd asynchronously by the controller.
  await client.batch.deleteNamespacedJob({
    name,
    namespace,
    propagationPolicy: "Background",
  });
}

// Pod for a Job is labeled batch.kubernetes.io/job-name=<jobName>.
// Returns the most recent Pod (Jobs with backoffLimit=0 should have at
// most one Pod, but if a retry slipped through we want the latest).
export async function getBuildJobPod(
  client: K8sClient,
  namespace: string,
  jobName: string,
): Promise<V1Pod | null> {
  const res = await client.core.listNamespacedPod({
    namespace,
    labelSelector: `batch.kubernetes.io/job-name=${jobName}`,
  });
  if (res.items.length === 0) return null;
  // Newest first by creationTimestamp.
  const sorted = [...res.items].sort((a, b) => {
    const at = a.metadata?.creationTimestamp?.getTime() ?? 0;
    const bt = b.metadata?.creationTimestamp?.getTime() ?? 0;
    return bt - at;
  });
  return sorted[0] ?? null;
}

// Terminal outcome of a Job read straight from its status counters, for
// when the Pod is already gone but the Job row survives. Returns null when
// the Job itself has been GC'd (404). `outcome` is null while the Job is
// still running (neither succeeded nor failed).
export type JobOutcome = {
  outcome: "succeeded" | "failed" | null;
};

export async function getBuildJobOutcome(
  client: K8sClient,
  namespace: string,
  jobName: string,
): Promise<JobOutcome | null> {
  let job: Awaited<ReturnType<typeof client.batch.readNamespacedJob>>;
  try {
    job = await client.batch.readNamespacedJob({ name: jobName, namespace });
  } catch (err) {
    // Only a genuine 404 means the Job was reclaimed. Any other error
    // (transient API/network) propagates so the caller leaves the build
    // in-flight and retries, rather than declaring it gone.
    if (isNotFound(err)) return null;
    throw err;
  }
  if ((job.status?.succeeded ?? 0) > 0) return { outcome: "succeeded" };
  if ((job.status?.failed ?? 0) > 0) return { outcome: "failed" };
  return { outcome: null };
}

// Materialize the per-build Secret with dockerconfig + the source
// credential (git-token for git builds, fetch-url for upload builds).
// Each build gets its own Secret (named build-<buildJobId>) so the
// credentials are tightly scoped and removed via ttlSecondsAfterFinished
// when the Job is GC'd.
export async function createBuildSecret(
  client: K8sClient,
  input: {
    name: string;
    namespace: string;
    dockerConfigJson: string;
    gitToken?: string;
    fetchUrl?: string;
  },
): Promise<void> {
  const stringData: Record<string, string> = {
    dockerconfig: input.dockerConfigJson,
  };
  if (input.gitToken) stringData["git-token"] = input.gitToken;
  if (input.fetchUrl) stringData["fetch-url"] = input.fetchUrl;
  await client.core.createNamespacedSecret({
    namespace: input.namespace,
    body: {
      apiVersion: "v1",
      kind: "Secret",
      type: "Opaque",
      metadata: {
        name: input.name,
        namespace: input.namespace,
        labels: { "stackberth.dev/component": "build" },
      },
      stringData,
    },
  });
}

export async function deleteBuildSecret(
  client: K8sClient,
  namespace: string,
  name: string,
): Promise<void> {
  await client.core.deleteNamespacedSecret({ name, namespace });
}
