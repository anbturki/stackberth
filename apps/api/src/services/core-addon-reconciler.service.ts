import { HOST_CLUSTER_BOOTSTRAP_STATE } from "@aliturki/stackberth-common/constants";
import { hostClustersRepository } from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";
import { hostClusterAddonService } from "./host-cluster-addon.service";

// Reliability backstop for core-addon auto-install. Handback already fires a best-effort installRequired when a cluster goes
// active, but that is one-shot: a transient failure (webhook not ready) or an
// api restart mid-window leaves required addons (cert-manager, zot, ...) uninstalled
// with no retry, silently leaving a cluster with, say, no TLS issuer.
// This boot sweep re-runs installRequired across every active host cluster.
// Idempotent: installKinds skips already-installed kinds and retries failed
// ones, so a healthy cluster is a cheap DB-only no-op (no Helm Job) and a stuck
// one recovers on the next api start.

let started = false;

export function startCoreAddonReconciler(): void {
  if (started) return;
  started = true;
  void reconcileAll().catch((err: unknown) =>
    console.error(
      "[core-addon-reconciler] bootstrap failed",
      errorMessage(err),
    ),
  );
}

async function reconcileAll(): Promise<void> {
  const clusters = await hostClustersRepository.listAll();
  const active = clusters.filter(
    (c) => c.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active,
  );
  for (const cluster of active) {
    try {
      const { installed } = await hostClusterAddonService.installRequired(
        cluster.id,
      );
      if (installed.length > 0) {
        console.log(
          `[core-addon-reconciler] ${cluster.slug}: installed ${installed
            .map((r) => r.kind)
            .join(", ")}`,
        );
      }
    } catch (err) {
      // Per-cluster isolation: one unreachable cluster must not stop the sweep.
      console.error(
        `[core-addon-reconciler] ${cluster.slug}: installRequired failed`,
        errorMessage(err),
      );
    }
  }
}
