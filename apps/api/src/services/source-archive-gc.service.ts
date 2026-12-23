// Orphan-archive GC. A tenant presigns + confirms a source upload
// before the create-app submit; if that submit never lands, the archive in
// the source-store bucket is owned by nothing and leaks forever (service
// hard-delete cascades archive cleanup, but an abandoned upload has no
// service to delete). This sweep lists the source-store, cross-checks every
// object against the archiveKeys any service or build_job references, and
// deletes only the unreferenced objects older than the configured TTL.
//
// Idempotent + safe by construction: a referenced key is never touched, a
// too-young key is retained, and DeleteObject on an already-gone key is a
// no-op - so concurrent runs across replicas cannot corrupt anything (no
// leader lock needed, matching the other periodic reconcilers).

import { config } from "@aliturki/stackberth-common/config";
import { sourceStore } from "@aliturki/stackberth-core/clients";
import {
  buildJobsRepository,
  servicesRepository,
} from "@aliturki/stackberth-db";
import { errorMessage } from "../lib/errors";

// Matches the key scheme in source-upload.service.ts (sources/<orgId>/<id>.<ext>).
const ARCHIVE_KEY_PREFIX = "sources/";
const SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const INITIAL_DELAY_MS = 30_000;

export type OrphanSweepResult = {
  scanned: number;
  referenced: number;
  orphaned: number;
  deleted: number;
  retained: number;
  dryRun: boolean;
};

// Deletes unreferenced source archives older than SOURCE_ARCHIVE_ORPHAN_TTL_HOURS.
// dryRun computes the plan and deletes nothing. Exported for the (future)
// admin trigger and smokes.
export async function sweepOrphanArchives(
  opts: { dryRun: boolean } = { dryRun: false },
  now: Date = new Date(),
): Promise<OrphanSweepResult> {
  const store = sourceStore.createSourceArchiveStore();
  const objects = await store.list(ARCHIVE_KEY_PREFIX);
  const referenced = new Set<string>([
    ...(await buildJobsRepository.listAllArchiveKeys()),
    ...(await servicesRepository.listAllArchiveKeys()),
  ]);
  const ttlMs = config.SOURCE_ARCHIVE_ORPHAN_TTL_HOURS * 60 * 60 * 1000;
  const cutoff = now.getTime() - ttlMs;

  const result: OrphanSweepResult = {
    scanned: objects.length,
    referenced: 0,
    orphaned: 0,
    deleted: 0,
    retained: 0,
    dryRun: opts.dryRun,
  };

  for (const obj of objects) {
    if (referenced.has(obj.key)) {
      result.referenced++;
      continue;
    }
    // Unknown age cannot prove abandonment; retain rather than risk deleting
    // an in-flight upload.
    if (!obj.lastModified || obj.lastModified.getTime() > cutoff) {
      result.retained++;
      continue;
    }
    result.orphaned++;
    if (opts.dryRun) continue;
    try {
      await store.delete(obj.key);
      result.deleted++;
    } catch (err) {
      console.warn(
        "[source-archive-gc] delete failed",
        obj.key,
        errorMessage(err),
      );
    }
  }
  return result;
}

let started = false;

export function startSourceArchiveGcSweep(): void {
  if (started) return;
  started = true;
  if (!sourceStore.isSourceArchiveConfigured()) {
    console.log(
      "[source-archive-gc] SOURCE_ARCHIVE_* unset; orphan sweep disabled",
    );
    return;
  }
  setTimeout(() => {
    void runOnce();
  }, INITIAL_DELAY_MS);
  setInterval(() => {
    void runOnce();
  }, SWEEP_INTERVAL_MS);
}

async function runOnce(): Promise<void> {
  try {
    const r = await sweepOrphanArchives({ dryRun: false });
    console.log(
      `[source-archive-gc] sweep done scanned=${r.scanned} referenced=${r.referenced} orphaned=${r.orphaned} deleted=${r.deleted} retained=${r.retained}`,
    );
  } catch (err) {
    console.error("[source-archive-gc] sweep failed", errorMessage(err));
  }
}
