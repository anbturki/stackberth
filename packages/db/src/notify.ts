// PostgreSQL LISTEN/NOTIFY plumbing for cross-replica fan-out of
// pipeline state changes. Every status-mutating repository
// call additionally pg_notify's a compact "go re-fetch <id>" payload to
// the pipeline_updates channel; subscribers (api replicas, via
// postgres-js sql.listen) re-publish to their local EventHub for SSE.
//
// One channel, one payload shape. Subscribers re-fetch the full row by
// id to get current state; the notify is a wake signal, not a delta.

import { sql } from "drizzle-orm";
import { getDb } from "./client";

export const PIPELINE_NOTIFY_CHANNEL = "pipeline_updates";

export type PipelineNotifyKind = "build_job" | "service_deploy";

export type PipelineNotifyPayload = {
  kind: PipelineNotifyKind;
  id: string;
  serviceId: string | null;
};

export const TENANT_NOTIFY_CHANNEL = "tenant_changed";

// Carries hosts (not just a tenant id) because soft-delete + rename need to
// invalidate hostnames the row no longer carries.
export type TenantNotifyPayload = {
  hosts: string[];
};

// Fire-and-forget: errors are logged but do not block the calling
// transaction. The DB write already succeeded; missing a notify is
// recoverable (subscribers fall back to periodic re-poll).
export async function notifyPipelineUpdate(
  payload: PipelineNotifyPayload,
): Promise<void> {
  try {
    const json = JSON.stringify(payload);
    await getDb().execute(
      sql`SELECT pg_notify(${PIPELINE_NOTIFY_CHANNEL}, ${json})`,
    );
  } catch (err) {
    // Don't escalate - status writes are durable; the notify is a
    // latency optimization.
    console.warn(
      "[notify] pipeline notify failed",
      err instanceof Error ? err.message : err,
    );
  }
}

export async function notifyTenantChanged(
  payload: TenantNotifyPayload,
): Promise<void> {
  if (payload.hosts.length === 0) return;
  try {
    const json = JSON.stringify(payload);
    await getDb().execute(
      sql`SELECT pg_notify(${TENANT_NOTIFY_CHANNEL}, ${json})`,
    );
  } catch (err) {
    console.warn(
      "[notify] tenant notify failed",
      err instanceof Error ? err.message : err,
    );
  }
}
