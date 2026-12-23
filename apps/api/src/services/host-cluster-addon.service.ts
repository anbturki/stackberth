import { config } from "@aliturki/stackberth-common/config";
import {
  ADDON_STATE,
  type HostClusterAddonKind,
  RECOMMENDED_NO_INPUT_ADDONS,
  requiredHostClusterAddons,
} from "@aliturki/stackberth-common/constants";
import type { InstallAddonInput } from "@aliturki/stackberth-common/schemas";
import { helm } from "@aliturki/stackberth-core/clients";
import {
  type HostClusterAddonEventRow,
  type HostClusterAddonRow,
  hostClusterAddonEventsRepository,
  hostClusterAddonsRepository,
  hostClustersRepository,
} from "@aliturki/stackberth-db";
import { isUniqueViolation } from "../lib/db-errors";
import { BadRequestError, errorMessage, NotFoundError } from "../lib/errors";
import {
  getHostClusterRegistry,
  type HostClusterK8sClient,
} from "../lib/host-cluster-registry";
import { ADDON_INSTALLERS } from "./addons";
import type { AddonPreInstallSecret } from "./addons/types";

function stripKeys(
  values: Record<string, unknown>,
  keys: readonly string[] | undefined,
): Record<string, unknown> {
  if (!keys || keys.length === 0) return values;
  const out: Record<string, unknown> = { ...values };
  for (const k of keys) delete out[k];
  return out;
}

const JOB_NAME_INSTALL_PREFIX = "addon-install";
const JOB_NAME_UNINSTALL_PREFIX = "addon-uninstall";
const ADDON_ID_PREFIX_LEN = 8;
const MAX_ERROR_LEN = 2048;
const ADDON_MAX_INFLIGHT_MS = 30 * 60 * 1000;
const ADDON_KIND_UNIQUE_CONSTRAINT = "host_cluster_addon_cluster_kind_uidx";

type Phase = "install" | "uninstall";

function jobName(phase: Phase, addonId: string): string {
  const prefix =
    phase === "install" ? JOB_NAME_INSTALL_PREFIX : JOB_NAME_UNINSTALL_PREFIX;
  return `${prefix}-${addonId.slice(0, ADDON_ID_PREFIX_LEN)}`;
}

function phaseForState(state: string): Phase | null {
  if (state === ADDON_STATE.installing) return "install";
  if (state === ADDON_STATE.uninstalling) return "uninstall";
  return null;
}

function truncateError(message: string): string {
  if (message.length <= MAX_ERROR_LEN) return message;
  const suffix = "...[truncated]";
  return message.slice(0, MAX_ERROR_LEN - suffix.length) + suffix;
}

async function assertHostClusterReady(hostClusterId: string): Promise<void> {
  const row = await hostClustersRepository.getById(hostClusterId);
  if (!row) throw new NotFoundError("HostCluster");
  if (row.bootstrapState !== "active") {
    throw new BadRequestError(
      `host cluster is in state '${row.bootstrapState}'; addons require 'active' (kubeconfig attached)`,
      "host_cluster_addon.cluster_not_active",
    );
  }
}

async function loadAddonForCluster(
  hostClusterId: string,
  addonId: string,
): Promise<HostClusterAddonRow> {
  const row = await hostClusterAddonsRepository.getById(addonId);
  if (!row || row.hostClusterId !== hostClusterId) {
    throw new NotFoundError("HostClusterAddon");
  }
  return row;
}

// Platform-default valuesOverride for a built-in core addon, so it installs
// with no per-cluster input. cert-manager needs the ACME account email; when a
// Cloudflare token is wired it also gets the token + the dns01 flag, which turn
// on the DNS-01 issuers (the default for app + registry Ingresses).
function coreAddonValues(
  kind: HostClusterAddonKind,
): Record<string, unknown> | undefined {
  if (kind === "cert-manager") {
    return {
      acmeEmail: config.PLATFORM_ACME_EMAIL,
      ...(config.CLOUDFLARE_API_TOKEN
        ? { cloudflareApiToken: config.CLOUDFLARE_API_TOKEN, dns01: true }
        : {}),
    };
  }
  return undefined;
}

// Serial fan-out install over a fixed kind list, skipping any already present
// (non-failed). Optional valuesFor supplies per-kind defaults (core addons).
async function installKinds(
  hostClusterId: string,
  kinds: readonly HostClusterAddonKind[],
  valuesFor?: (
    kind: HostClusterAddonKind,
  ) => Record<string, unknown> | undefined,
): Promise<{
  installed: HostClusterAddonRow[];
  skipped: HostClusterAddonKind[];
}> {
  await assertHostClusterReady(hostClusterId);
  const existing =
    await hostClusterAddonsRepository.listByCluster(hostClusterId);
  const installedKinds = new Set(
    existing
      .filter((r) => r.state !== ADDON_STATE.failed)
      .map((r) => r.kind as HostClusterAddonKind),
  );
  const installed: HostClusterAddonRow[] = [];
  const skipped: HostClusterAddonKind[] = [];
  for (const kind of kinds) {
    if (installedKinds.has(kind)) {
      skipped.push(kind);
      continue;
    }
    const valuesOverride = valuesFor?.(kind);
    const row = await hostClusterAddonService.install({
      hostClusterId,
      body: valuesOverride ? { kind, valuesOverride } : { kind },
      // Internal fan-out is the intended path for required addons.
      allowRequired: true,
    });
    installed.push(row);
  }
  return { installed, skipped };
}

type InstallArtifacts = {
  persistedValues: Record<string, unknown>;
  chartValues: Record<string, unknown>;
  extra: { yaml: string; waitFor?: string } | undefined;
  preInstallSecrets: AddonPreInstallSecret[];
};

// Run provision -> buildValues -> strip secrets/template-inputs -> render extra
// manifests + pre-install secrets. Any installer-supplied step that throws is
// surfaced as a BadRequestError; nothing here touches the DB or the cluster.
async function resolveInstallArtifacts(
  installer: NonNullable<(typeof ADDON_INSTALLERS)[HostClusterAddonKind]>,
  hostClusterId: string,
  valuesOverride: Record<string, unknown>,
): Promise<InstallArtifacts> {
  let rawOverride = valuesOverride;
  if (installer.provision) {
    const hostCluster = await hostClustersRepository.getById(hostClusterId);
    if (!hostCluster) throw new NotFoundError("Host cluster");
    try {
      rawOverride = {
        ...rawOverride,
        ...(await installer.provision(hostCluster)),
      };
    } catch (err) {
      throw new BadRequestError(
        errorMessage(err),
        "host_cluster_addon.provision_failed",
      );
    }
  }

  let rawValues: Record<string, unknown>;
  try {
    rawValues = installer.buildValues
      ? installer.buildValues(rawOverride)
      : { ...installer.defaultValues, ...rawOverride };
  } catch (err) {
    throw new BadRequestError(
      errorMessage(err),
      "host_cluster_addon.invalid_values",
    );
  }

  const persistedValues = stripKeys(rawValues, installer.secretKeys);
  // Chart values exclude template-only inputs (e.g. cert-manager's acmeEmail)
  // so a strict chart values.schema.json doesn't reject them.
  const chartValues = stripKeys(persistedValues, installer.templateInputKeys);

  let extra: InstallArtifacts["extra"];
  if (installer.extraManifestsTemplate) {
    try {
      extra = installer.extraManifestsTemplate(persistedValues);
    } catch (err) {
      throw new BadRequestError(
        errorMessage(err),
        "host_cluster_addon.invalid_values",
      );
    }
  }

  let preInstallSecrets: AddonPreInstallSecret[] = [];
  if (installer.preInstallSecretsTemplate) {
    try {
      preInstallSecrets = installer.preInstallSecretsTemplate(rawValues);
    } catch (err) {
      throw new BadRequestError(
        errorMessage(err),
        "host_cluster_addon.invalid_values",
      );
    }
  }

  return { persistedValues, chartValues, extra, preInstallSecrets };
}

export const hostClusterAddonService = {
  async list(hostClusterId: string): Promise<HostClusterAddonRow[]> {
    const rows = await hostClusterAddonsRepository.listByCluster(hostClusterId);
    const refreshed = await Promise.all(rows.map((r) => refreshIfActive(r)));
    const adopted = await adoptInClusterReleases(hostClusterId, refreshed);
    return adopted;
  },

  async get(
    hostClusterId: string,
    addonId: string,
  ): Promise<HostClusterAddonRow> {
    const row = await loadAddonForCluster(hostClusterId, addonId);
    return refreshIfActive(row);
  },

  async install(input: {
    hostClusterId: string;
    body: InstallAddonInput;
    // Set by the internal required-set installer (installRequired). A manual
    // caller (admin route / MCP) leaves it false, so required addons - which are
    // auto-installed and locked - are refused here.
    allowRequired?: boolean;
    // Re-run the render+SSA over an addon that is already present. Without it a
    // non-failed row is "already installed" and the only way back is uninstall
    // first - which required addons forbid, leaving a broken one unrepairable.
    reinstall?: boolean;
  }): Promise<HostClusterAddonRow> {
    await assertHostClusterReady(input.hostClusterId);
    if (!input.allowRequired) {
      const cluster = await hostClustersRepository.getById(input.hostClusterId);
      if (
        cluster &&
        requiredHostClusterAddons(cluster.registryMode).includes(
          input.body.kind,
        )
      ) {
        throw new BadRequestError(
          `'${input.body.kind}' is a required component and is installed automatically; it cannot be installed manually`,
          "host_cluster_addon.required_auto_managed",
        );
      }
    }
    const installer = ADDON_INSTALLERS[input.body.kind];
    if (!installer) {
      throw new BadRequestError(
        `addon kind '${input.body.kind}' is not yet installable from this console`,
        "host_cluster_addon.kind_unsupported",
      );
    }

    // A prior failed install isn't soft-deleted, so the partial unique index
    // (cluster, kind) WHERE deleted_at IS NULL still holds the slot. Re-create
    // would hit the constraint, so free a failed slot here; an active/installing
    // one is a genuine "already installed".
    const existing = await hostClusterAddonsRepository.getByClusterAndKind({
      hostClusterId: input.hostClusterId,
      kind: input.body.kind,
    });
    if (existing) {
      if (existing.state !== ADDON_STATE.failed && !input.reinstall) {
        throw new BadRequestError(
          `addon '${input.body.kind}' is already installed on this cluster; uninstall first to reinstall`,
          "host_cluster_addon.already_installed",
        );
      }
      await hostClusterAddonsRepository.softDelete(existing.id);
    }

    const { persistedValues, chartValues, extra, preInstallSecrets } =
      await resolveInstallArtifacts(
        installer,
        input.hostClusterId,
        input.body.valuesOverride ?? {},
      );

    let row: HostClusterAddonRow;
    try {
      row = await hostClusterAddonsRepository.create({
        hostClusterId: input.hostClusterId,
        kind: input.body.kind,
        helmReleaseName: installer.releaseName,
        helmReleaseLabel: installer.releaseLabel,
        namespace: installer.namespace,
        chartRepo: installer.chartRepo,
        chartName: installer.chartName,
        chartVersion: installer.chartVersion,
        valuesJson: persistedValues,
      });
    } catch (err) {
      if (isUniqueViolation(err, ADDON_KIND_UNIQUE_CONSTRAINT)) {
        throw new BadRequestError(
          `addon '${input.body.kind}' is already installed on this cluster; uninstall first to reinstall`,
          "host_cluster_addon.already_installed",
        );
      }
      throw err;
    }

    const client = await getHostClusterRegistry().get(input.hostClusterId);
    const name = jobName("install", row.id);
    await bestEffortCleanup(client, name);
    try {
      for (const secret of preInstallSecrets) {
        await helm.applyAddonSecret(client, secret);
      }
      await helm.installHelmChart(client, {
        jobName: name,
        releaseName: installer.releaseName,
        namespace: installer.namespace,
        chartRepo: installer.chartRepo,
        chartName: installer.chartName,
        chartVersion: installer.chartVersion,
        values: chartValues,
        extra,
      });
    } catch (err) {
      return (
        (await hostClusterAddonsRepository.updateState({
          id: row.id,
          state: ADDON_STATE.failed,
          errorMessage: truncateError(errorMessage(err)),
          activeJobName: null,
        })) ?? row
      );
    }
    return (
      (await hostClusterAddonsRepository.updateState({
        id: row.id,
        state: ADDON_STATE.installing,
        activeJobName: name,
        errorMessage: null,
      })) ?? row
    );
  },

  // Fan-out installs for every kind in RECOMMENDED_NO_INPUT_ADDONS that
  // isn't already installed. Serial to keep error attribution clean and
  // avoid hammering the cluster's helm-fetch egress. Returns the rows for
  // every recommended kind (skipped + newly-installing) so the UI shows
  // accurate state.
  async installRecommended(hostClusterId: string): Promise<{
    installed: HostClusterAddonRow[];
    skipped: HostClusterAddonKind[];
  }> {
    return installKinds(hostClusterId, RECOMMENDED_NO_INPUT_ADDONS);
  },

  // Install every required component for this cluster (requiredHostClusterAddons:
  // the always-on core plus zot when it hosts its own registry) with their
  // platform defaults. Idempotent - skips any already installed. Called
  // automatically when a host cluster becomes active and on demand (e.g. for a
  // cluster that activated before a component became required). zot resolves its
  // own R2 config via its provision step, so no per-cluster input is needed here.
  async installRequired(hostClusterId: string): Promise<{
    installed: HostClusterAddonRow[];
    skipped: HostClusterAddonKind[];
  }> {
    const cluster = await hostClustersRepository.getById(hostClusterId);
    if (!cluster) throw new NotFoundError("Host cluster");
    return installKinds(
      hostClusterId,
      requiredHostClusterAddons(cluster.registryMode),
      coreAddonValues,
    );
  },

  // Re-run the render+SSA for one required addon whose workload is broken. The
  // manual install/uninstall pair is locked for required addons, so without this
  // a crash-looping core component has no console-side repair at all - the row
  // says installed forever and the only fix is kubectl.
  async repair(
    hostClusterId: string,
    kind: HostClusterAddonKind,
  ): Promise<HostClusterAddonRow> {
    const valuesOverride = coreAddonValues(kind);
    return hostClusterAddonService.install({
      hostClusterId,
      body: valuesOverride ? { kind, valuesOverride } : { kind },
      allowRequired: true,
      reinstall: true,
    });
  },

  async listEvents(
    hostClusterId: string,
    addonId: string,
  ): Promise<HostClusterAddonEventRow[]> {
    const row = await loadAddonForCluster(hostClusterId, addonId);
    if (phaseForState(row.state) !== null && row.activeJobName) {
      // Best-effort: sync log markers into events before returning so the UI
      // sees fresh stage progress without waiting for the next list poll.
      try {
        const client = await getHostClusterRegistry().get(hostClusterId);
        await syncStageEvents(client, row);
      } catch {
        // Cluster unreachable: fall through to whatever's already in DB.
      }
    }
    return hostClusterAddonEventsRepository.listByAddon(addonId);
  },

  async uninstall(
    hostClusterId: string,
    addonId: string,
  ): Promise<HostClusterAddonRow> {
    const row = await loadAddonForCluster(hostClusterId, addonId);
    const cluster = await hostClustersRepository.getById(hostClusterId);
    if (
      cluster &&
      requiredHostClusterAddons(cluster.registryMode).includes(
        row.kind as HostClusterAddonKind,
      )
    ) {
      throw new BadRequestError(
        `'${row.kind}' is a required component and cannot be uninstalled`,
        "host_cluster_addon.required_auto_managed",
      );
    }
    const client = await getHostClusterRegistry().get(row.hostClusterId);
    const name = jobName("uninstall", row.id);
    await bestEffortCleanup(client, name);
    try {
      await helm.uninstallHelm(client, {
        jobName: name,
        namespace: row.namespace,
        releaseLabel: row.helmReleaseLabel,
      });
    } catch (err) {
      return (
        (await hostClusterAddonsRepository.updateState({
          id: row.id,
          state: ADDON_STATE.failed,
          errorMessage: truncateError(errorMessage(err)),
          activeJobName: null,
        })) ?? row
      );
    }
    return (
      (await hostClusterAddonsRepository.updateState({
        id: row.id,
        state: ADDON_STATE.uninstalling,
        activeJobName: name,
        errorMessage: null,
      })) ?? row
    );
  },
};

async function bestEffortCleanup(
  client: HostClusterK8sClient,
  name: string,
): Promise<void> {
  await helm.cleanupHelmJob(client, name).catch(() => {});
}

// For every installer kind without a (non-soft-deleted) DB row, query the
// cluster for a Helm release matching that kind's namespace+releaseName.
// If found, insert a DB row in state=installed using the live chartVersion.
// Lets the UI reflect addons installed out-of-band (helm CLI, prior console
// instance, restored DB). Best-effort: any failure leaves the rows as-is.
async function adoptInClusterReleases(
  hostClusterId: string,
  existing: HostClusterAddonRow[],
): Promise<HostClusterAddonRow[]> {
  const presentKinds = new Set(existing.map((r) => r.kind));
  const candidates = Object.entries(ADDON_INSTALLERS).filter(
    ([kind, installer]) =>
      installer !== null && !presentKinds.has(kind as HostClusterAddonKind),
  ) as [
    HostClusterAddonKind,
    NonNullable<(typeof ADDON_INSTALLERS)[HostClusterAddonKind]>,
  ][];
  if (candidates.length === 0) return existing;

  let client: HostClusterK8sClient;
  try {
    client = await getHostClusterRegistry().get(hostClusterId);
  } catch {
    return existing;
  }

  const adopted: HostClusterAddonRow[] = [];
  for (const [kind, installer] of candidates) {
    let info: helm.HelmReleaseInfo;
    try {
      info = await helm.helmReleaseInfo(
        client,
        installer.namespace,
        installer.releaseName,
      );
    } catch {
      continue;
    }
    if (!info.installed) continue;
    try {
      const row = await hostClusterAddonsRepository.create({
        hostClusterId,
        kind,
        helmReleaseName: installer.releaseName,
        helmReleaseLabel: installer.releaseLabel,
        namespace: installer.namespace,
        chartRepo: installer.chartRepo,
        chartName: installer.chartName,
        chartVersion: info.chartVersion ?? installer.chartVersion,
        valuesJson: {},
        state: ADDON_STATE.installed,
        installedAt: new Date(),
      });
      adopted.push(row);
    } catch {
      // Race vs an in-flight install POST: drop and let the next list catch up.
    }
  }
  return [...existing, ...adopted];
}

async function refreshIfActive(
  row: HostClusterAddonRow,
): Promise<HostClusterAddonRow> {
  const phase = phaseForState(row.state);
  if (!phase) return row;
  if (!row.activeJobName) return row;

  const expectedPrefix =
    phase === "install" ? JOB_NAME_INSTALL_PREFIX : JOB_NAME_UNINSTALL_PREFIX;
  if (!row.activeJobName.startsWith(expectedPrefix)) {
    return forceFail(row, "job name does not match expected phase prefix");
  }

  if (Date.now() - row.updatedAt.getTime() > ADDON_MAX_INFLIGHT_MS) {
    return forceFail(
      row,
      "addon stuck in-flight beyond max age; manual intervention required",
    );
  }

  let client: HostClusterK8sClient;
  try {
    client = await getHostClusterRegistry().get(row.hostClusterId);
  } catch {
    return row;
  }
  let status: helm.HelmJobStatus;
  try {
    status = await helm.getHelmJobStatus(client, row.activeJobName);
  } catch {
    return row;
  }
  await syncStageEvents(client, row).catch(() => {});
  return applyJobStatus(row, phase, status, client);
}

// Tails the Job pod's logs and upserts any new `>>>STAGE:` markers as
// host_cluster_addon_event rows. Unique (addon_id, stage, status) dedupes
// across re-reads. Errors swallowed: stage events are progress UI, not
// correctness-critical.
async function syncStageEvents(
  client: HostClusterK8sClient,
  row: HostClusterAddonRow,
): Promise<void> {
  if (!row.activeJobName) return;
  const markers = await helm.readAddonStageMarkers(client, row.activeJobName);
  if (markers.length === 0) return;
  await hostClusterAddonEventsRepository.upsertMany(
    markers.map((m) => ({
      hostClusterAddonId: row.id,
      stage: m.stage,
      status: m.status,
      message: m.message,
      durationMs: m.durationMs,
      occurredAt: m.occurredAt,
    })),
  );
}

async function applyJobStatus(
  row: HostClusterAddonRow,
  phase: Phase,
  status: helm.HelmJobStatus,
  client: HostClusterK8sClient,
): Promise<HostClusterAddonRow> {
  if (status.state === "running" || status.state === "missing") return row;
  const finalize = async (
    result: HostClusterAddonRow,
  ): Promise<HostClusterAddonRow> => {
    if (row.activeJobName) await bestEffortCleanup(client, row.activeJobName);
    return result;
  };

  if (phase === "install" && status.state === "succeeded") {
    const updated = await transitionToInstalled(row);
    return finalize(updated ?? row);
  }
  if (phase === "uninstall" && status.state === "succeeded") {
    await hostClusterAddonsRepository.softDelete(row.id);
    return finalize({ ...row, deletedAt: new Date() });
  }
  const updated = await transitionToFailed(row, status.errorMessage);
  return finalize(updated ?? row);
}

async function transitionToInstalled(
  row: HostClusterAddonRow,
): Promise<HostClusterAddonRow | null> {
  return hostClusterAddonsRepository.updateState({
    id: row.id,
    state: ADDON_STATE.installed,
    activeJobName: null,
    errorMessage: null,
    installedAt: row.installedAt ?? new Date(),
  });
}

async function transitionToFailed(
  row: HostClusterAddonRow,
  message: string | undefined,
): Promise<HostClusterAddonRow | null> {
  return hostClusterAddonsRepository.updateState({
    id: row.id,
    state: ADDON_STATE.failed,
    activeJobName: null,
    errorMessage: truncateError(
      message ?? "addon Job failed without log output",
    ),
  });
}

async function forceFail(
  row: HostClusterAddonRow,
  message: string,
): Promise<HostClusterAddonRow> {
  const updated = await hostClusterAddonsRepository.updateState({
    id: row.id,
    state: ADDON_STATE.failed,
    activeJobName: null,
    errorMessage: truncateError(message),
  });
  return updated ?? row;
}
