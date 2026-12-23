import { z } from "zod";
import { MANAGED_SERVICE_KIND, storageQty } from "./shared";

// Engine is Valkey (BSD-3 Linux Foundation fork of Redis 7.2.4). Tenant-facing brand is
// "Redis-compatible"; the engine identity is shown on the service
// detail page. Single-node v1; HA (Sentinel / Cluster mode) deferred.
export const redisSpecSchema = z.object({
  kind: z.literal(MANAGED_SERVICE_KIND.REDIS),
  valkeyVersion: z.literal("8").default("8"),
  storageSize: storageQty.default("1Gi"),
  backupSchedule: z
    .string()
    .min(9)
    .max(64)
    .regex(/^[\d*/,\- ]+$/, { message: "cron expression" })
    .default("0 */6 * * *"),
  // Schema-only for now; not yet wired into R2 bucket lifecycle.
  backupRetention: z.enum(["7d", "30d", "90d"]).default("7d"),
  // AUTH password. If omitted, the handler generates a 32-char
  // alphanumeric password and stores it in the K8s basic-auth Secret.
  // Stored only inside the Secret; never persisted in the
  // managed_service.spec column (service-layer redaction at create).
  password: z.string().min(8).max(128).optional(),
});
export type RedisSpec = z.infer<typeof redisSpecSchema>;
