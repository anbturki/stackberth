import { DURABLE_JOB_KIND } from "@aliturki/stackberth-common/constants";
import { z } from "zod";

// A job payload crosses a process boundary and may be replayed minutes later
// in a different process, so it carries ids and primitives only - never a
// live SDK client, a resolved deploy target, or a decrypted secret. Anything
// derived is re-derived on the far side from the ids here.

export const endpointReadinessPayloadSchema = z.object({
  buildJobId: z.string().min(1),
  url: z.string().url().nullable(),
  isPublic: z.boolean(),
});

export type EndpointReadinessPayload = z.infer<
  typeof endpointReadinessPayloadSchema
>;

export const clusterBootstrapWatchPayloadSchema = z.object({
  hostClusterId: z.string().min(1),
  // The cluster_bootstrap_token row id, NOT the RFC 8628 device_code value:
  // the event payload lands in Duraton's event log, readable by a "public"
  // API key, and device_code is itself a
  // bearer-adjacent secret an attacker could poll with. The token row's own
  // cuid2 id is a safe, unique-per-attempt substitute for dedup.
  attemptId: z.string().min(1),
});

export type ClusterBootstrapWatchPayload = z.infer<
  typeof clusterBootstrapWatchPayloadSchema
>;

export type DurableJob =
  | {
      kind: (typeof DURABLE_JOB_KIND)["endpoint-readiness"];
      payload: EndpointReadinessPayload;
    }
  | {
      kind: (typeof DURABLE_JOB_KIND)["cluster-bootstrap-watch"];
      payload: ClusterBootstrapWatchPayload;
    };

// Two jobs with the same key are the same work. The engine drops a repeat
// within its dedupe window, so an at-least-once caller cannot start the same
// watch twice.
export function durableJobKey(job: DurableJob): string {
  switch (job.kind) {
    case DURABLE_JOB_KIND["endpoint-readiness"]:
      return `${job.kind}:${job.payload.buildJobId}`;
    case DURABLE_JOB_KIND["cluster-bootstrap-watch"]:
      return `${job.kind}:${job.payload.attemptId}`;
    default: {
      const exhaustive: never = job;
      throw new Error(`unhandled durable job kind: ${String(exhaustive)}`);
    }
  }
}
