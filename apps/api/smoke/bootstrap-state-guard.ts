// Smoke for the bootstrap setFailed state-guard.
// A late install.sh error event (e.g. the EXIT trap firing after a successful
// handback) must NEVER demote an already-active cluster back to 'failed'.
// Verifies the repository-level guard end-to-end against the live DB:
//   pending --setFailed--> failed        (allowed)
//   failed  --attach----->  active        (handback)
//   active  --setFailed--> still active   (GUARD)
// Skips (78) outside the api container where DATABASE_URL is unset.

import {
  HOST_CLUSTER_BOOTSTRAP_STATE,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import {
  closeDb,
  hostClustersRepository,
  tenantsRepository,
} from "@aliturki/stackberth-db";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    throw new Error(msg);
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log("SKIP: DATABASE_URL unset (run inside the api container)");
    process.exit(78);
  }
  const platform = await tenantsRepository.getById(PLATFORM_TENANT_ID);
  if (!platform) {
    console.log("SKIP: platform tenant row absent (migrations not applied)");
    process.exit(78);
  }

  // Stable-but-unique per run; soft-delete frees the partial-unique tag on exit.
  const suffix = `${Date.now().toString(36)}`;
  const tag = `tag:platform-tenant-smoke-guard-${suffix}`;
  let createdId: string | null = null;

  try {
    const row = await hostClustersRepository.create({
      tenantId: PLATFORM_TENANT_ID,
      slug: `smoke-guard-${suffix}`,
      displayName: "smoke state-guard",
      region: "smoke",
      provider: "smoke",
      tailscaleTag: tag,
    });
    createdId = row.id;
    assert(
      row.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.pending,
      `fresh row should be pending, got ${row.bootstrapState}`,
    );

    console.log("[1] pending -> setFailed flips to failed ...");
    const failed = await hostClustersRepository.setFailed({
      id: row.id,
      error: "smoke: simulated bootstrap failure",
    });
    assert(failed, "setFailed returned null for a pending row");
    assert(
      failed.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.failed,
      `pending should become failed, got ${failed.bootstrapState}`,
    );

    console.log("[2] failed -> attachKubeconfig transitions to active ...");
    const active = await hostClustersRepository.attachKubeconfig({
      id: row.id,
      encryptedKubeconfig: "smoke-dummy-encrypted",
      transitionToActive: true,
    });
    assert(active, "attachKubeconfig returned null");
    assert(
      active.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active,
      `should be active, got ${active.bootstrapState}`,
    );

    console.log("[3] GUARD: setFailed on an active row is a no-op ...");
    const guarded = await hostClustersRepository.setFailed({
      id: row.id,
      error: "smoke: late EXIT-trap error after handback",
    });
    assert(
      guarded === null,
      "setFailed must return null (no-op) for an active row",
    );
    const after = await hostClustersRepository.getById(row.id);
    assert(after, "row vanished");
    assert(
      after.bootstrapState === HOST_CLUSTER_BOOTSTRAP_STATE.active,
      `REGRESSION: active cluster demoted to ${after.bootstrapState}`,
    );
    assert(
      after.bootstrapError === null,
      "active cluster's bootstrapError must stay clean after the guarded call",
    );

    console.log("");
    console.log("OK - bootstrap-state-guard smoke (3/3 checks)");
  } finally {
    if (createdId) {
      await hostClustersRepository.softDelete(createdId).catch((e) => {
        console.warn(
          "  cleanup: soft-delete failed:",
          e instanceof Error ? e.message : e,
        );
      });
    }
  }
}

// Close the DB pool so the process exits naturally (an open postgres-js pool +
// its reconnect timer would otherwise keep the event loop alive and hang the
// serial runner). process.exitCode over process.exit so buffered stdout flushes.
main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
