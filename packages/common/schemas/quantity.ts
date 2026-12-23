import { z } from "zod";

// The k8s quantity grammar the platform actually parses. Kept deliberately
// narrow: a resource override that ever reaches memoryToMi/cpuToMillicores
// below must be a shape they can handle, so the schema edge rejects anything
// else instead of letting "2G"/"fast"/raw bytes turn into NaN or a throw deep
// in the reconciler.

// CPU: integer millicores ("500m") or (decimal) cores ("2", "0.5").
export const K8S_CPU_QUANTITY_RE = /^(?:\d+m|\d+(?:\.\d+)?)$/;
// Memory/storage: a Mi or Gi suffix only (binary). Broader SI suffixes are
// intentionally unsupported so the value never outruns memoryToMi.
export const K8S_MEMORY_QUANTITY_RE = /^\d+(?:\.\d+)?(?:Mi|Gi)$/;

// Sane magnitude ceilings so an absurd override string ("9999...9m") can't
// reach the parser as Infinity or an int64-overflowing quantity the apiserver
// rejects. Generous headroom above any real tier (pro tops out at 16 cores /
// 32Gi); the tier ceiling + ResourceQuota are the real per-tenant caps.
const MAX_CPU_MILLICORES = 1024 * 1000; // 1024 cores
const MAX_MEMORY_MI = 64 * 1024 * 1024; // 64Ti

// The refine runs even when the regex check fails (zod accumulates issues), and
// the parsers throw on a non-matching string, so each refine short-circuits to
// true for a grammar-invalid value - the regex issue already covers it.
export const cpuQuantitySchema = z
  .string()
  .regex(K8S_CPU_QUANTITY_RE, {
    message: "must be a CPU quantity in cores or millicores, e.g. 2, 0.5, 500m",
  })
  .refine(
    (q) =>
      !K8S_CPU_QUANTITY_RE.test(q) || cpuToMillicores(q) <= MAX_CPU_MILLICORES,
    { message: "CPU quantity is implausibly large" },
  );
export const memoryQuantitySchema = z
  .string()
  .regex(K8S_MEMORY_QUANTITY_RE, {
    message: "must be a memory quantity in Mi or Gi, e.g. 256Mi, 4Gi",
  })
  .refine(
    (q) => !K8S_MEMORY_QUANTITY_RE.test(q) || memoryToMi(q) <= MAX_MEMORY_MI,
    { message: "memory quantity is implausibly large" },
  );

// "4" -> 4000, "500m" -> 500. Assumes K8S_CPU_QUANTITY_RE already matched.
export function cpuToMillicores(q: string): number {
  return q.endsWith("m")
    ? Math.round(Number(q.slice(0, -1)))
    : Math.round(Number(q) * 1000);
}

// Gi/Mi -> Mi. Throws on anything K8S_MEMORY_QUANTITY_RE would reject.
export function memoryToMi(q: string): number {
  const m = q.match(/^(\d+(?:\.\d+)?)(Gi|Mi)$/);
  if (!m) throw new Error(`unsupported memory quantity: ${q}`);
  return Math.round(Number(m[1]) * (m[2] === "Gi" ? 1024 : 1));
}
