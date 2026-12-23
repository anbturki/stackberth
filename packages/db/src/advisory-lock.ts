// PostgreSQL advisory-lock helper for singleton background loops in
// multi-replica deployments.
//
// pg_try_advisory_lock(key) is a non-blocking attempt: returns true if
// it acquired the lock, false if another session already holds it.
// Session-scoped locks are pinned to the postgres connection that
// acquired them; the matching pg_advisory_unlock must run on the SAME
// connection or postgres logs `you don't own a lock of type
// ExclusiveLock` and the lock leaks until the holding connection dies.
//
// postgres-js maintains a pool, so the helper reserves a connection
// for the acquire+work+release triad via sql.reserve() and exposes the
// whole thing as a single callback - impossible to misuse.
//
// Lock-key registry (32-bit ints; pick stable values per loop):
//   0xb0b    -> build orchestrator claim loop (non-blocking single-leader)
//   0xb0c    -> build status watcher (non-blocking single-leader)
//   0x7e147  -> tenant custom-domain sync (MB-tenant, blocking serializer)
//   0x7e148  -> tenant subdomain sync (blocking serializer)
//   0x7e149  -> host-cluster app-DNS wildcard sync (blocking serializer)
//   0x05e70  -> personal-org creation on first session (blocking serializer)
// Add new keys here and in code that uses them.

import { getPostgresClient } from "./client";

export const ADVISORY_LOCK_KEYS = {
  BUILD_ORCHESTRATOR: 0xb0b,
  // Deliberately NOT the same key as BUILD_ORCHESTRATOR. The watcher holds a
  // session-scoped lock across per-build k8s calls; sharing one key meant a
  // container suspended mid-reconcile stranded that lock and then blocked the
  // claim loop too, so queued builds never got a Job. The two loops touch
  // disjoint row sets (queued vs in-flight) and never needed mutual exclusion.
  BUILD_STATUS_WATCHER: 0xb0c,
  TENANT_DOMAIN_SYNC: 0x7e147,
  TENANT_SUBDOMAIN_SYNC: 0x7e148,
  HOST_CLUSTER_APP_DNS_SYNC: 0x7e149,
  USER_PERSONAL_ORG_INIT: 0x05e70,
} as const;
export type AdvisoryLockKey =
  (typeof ADVISORY_LOCK_KEYS)[keyof typeof ADVISORY_LOCK_KEYS];

// Try to acquire the lock and, if acquired, run `work` while holding
// it. Returns:
//   { acquired: true, result }  - lock was held; `work` ran to completion
//   { acquired: false }         - another replica is the leader; `work` did not run
//
// `work` MUST NOT return until the work-under-lock is done; fire-and-
// forget tasks spawned inside `work` will continue running after the
// lock is released (this is intentional for the build orchestrator,
// which claims rows under the lock and spawns the actual K8s Jobs
// outside of it).
export async function withAdvisoryLock<T>(
  key: AdvisoryLockKey,
  work: () => Promise<T>,
): Promise<{ acquired: true; result: T } | { acquired: false }> {
  const sql = getPostgresClient();
  const conn = await sql.reserve();
  try {
    const acqRows = await conn`SELECT pg_try_advisory_lock(${key}) AS acquired`;
    const acquired = Boolean(
      (acqRows[0] as { acquired?: boolean } | undefined)?.acquired,
    );
    if (!acquired) return { acquired: false };
    try {
      const result = await work();
      return { acquired: true, result };
    } finally {
      // Release on the same connection. Errors here are non-fatal: if
      // the unlock fails the lock will auto-release when the reserved
      // connection closes below.
      await conn`SELECT pg_advisory_unlock(${key})`.catch((err: unknown) =>
        console.warn(
          "[advisory-lock] release failed",
          { key },
          err instanceof Error ? err.message : err,
        ),
      );
    }
  } finally {
    conn.release();
  }
}

// Transaction-scoped variant. Postgres drops an xact lock at COMMIT/ROLLBACK
// with no explicit unlock, so - unlike the session-scoped helper above - it
// cannot outlive the transaction even if the process is frozen or evicted
// mid-callback and never reaches its `finally`.
//
// That failure is not theoretical: the api runs in a Cloudflare Container that
// can be suspended between ticks. One suspension while holding 0xb0b left the
// lock granted on an idle pooled connection, every later workerTick lost
// pg_try_advisory_lock, and the build queue wedged permanently - builds sat in
// `queued` with no Job ever created.
//
// `work` runs INSIDE the transaction, so use this only for short, DB-only
// critical sections. Anything doing network I/O under the lock (the DNS/domain
// serializers) must keep the session-scoped helper rather than hold a
// transaction open across a remote call.
export async function withAdvisoryXactLock<T>(
  key: AdvisoryLockKey,
  work: () => Promise<T>,
): Promise<{ acquired: true; result: T } | { acquired: false }> {
  const sql = getPostgresClient();
  return sql.begin(async (tx) => {
    const rows = await tx`SELECT pg_try_advisory_xact_lock(${key}) AS acquired`;
    const acquired = Boolean(
      (rows[0] as { acquired?: boolean } | undefined)?.acquired,
    );
    if (!acquired) return { acquired: false as const };
    return { acquired: true as const, result: await work() };
  }) as Promise<{ acquired: true; result: T } | { acquired: false }>;
}

// Blocking variant: waits for the lock instead of returning {acquired:false}.
// Use for serializers where dropping a contender silently would lose intent.
// `lock_timeout` bounds the wait so a wedged leader can't park every replica's
// reserved connection forever; on timeout the SELECT throws (PG error 55P03)
// and the caller's catch chain runs.
const BLOCKING_LOCK_TIMEOUT_MS = 30_000;

export async function withBlockingAdvisoryLock<T>(
  key: AdvisoryLockKey,
  work: () => Promise<T>,
): Promise<T> {
  const sql = getPostgresClient();
  const conn = await sql.reserve();
  let acquired = false;
  try {
    // SET cannot bind parameters; use set_config() which does. Session-scoped
    // (third arg false) so we must clear it before releasing the connection.
    const ms = `${BLOCKING_LOCK_TIMEOUT_MS}ms`;
    await conn`SELECT set_config('lock_timeout', ${ms}, false)`;
    try {
      await conn`SELECT pg_advisory_lock(${key})`;
      acquired = true;
      return await work();
    } finally {
      if (acquired) {
        await conn`SELECT pg_advisory_unlock(${key})`.catch((err: unknown) =>
          console.warn(
            "[advisory-lock] release failed",
            { key },
            err instanceof Error ? err.message : err,
          ),
        );
      }
      await conn`SELECT set_config('lock_timeout', '0', false)`.catch(
        (err: unknown) =>
          console.warn(
            "[advisory-lock] lock_timeout reset failed; leaking 30s timeout into next checkout",
            { key },
            err instanceof Error ? err.message : err,
          ),
      );
    }
  } finally {
    conn.release();
  }
}
