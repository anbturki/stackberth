import { z } from "zod";
import { HOST_CLUSTER_ADDON_KINDS } from "../constants";

export const ADDON_VALUES_OVERRIDE_MAX_BYTES = 64 * 1024;

export const installAddonInputSchema = z.object({
  kind: z.enum(HOST_CLUSTER_ADDON_KINDS),
  valuesOverride: z
    .record(z.string(), z.unknown())
    .refine(
      (v) => JSON.stringify(v ?? {}).length <= ADDON_VALUES_OVERRIDE_MAX_BYTES,
      {
        message: `valuesOverride exceeds ${ADDON_VALUES_OVERRIDE_MAX_BYTES} bytes`,
      },
    )
    .optional(),
});
export type InstallAddonInput = z.infer<typeof installAddonInputSchema>;

// Mirrors the stage names the Helm Job emits as `>>>STAGE:<name>:<status>...`
// markers. UI renders one row per stage in install/uninstall order.
export const ADDON_INSTALL_STAGES = [
  "repo-add",
  "repo-update",
  "render-apply",
  "wait-extras",
  "apply-extras",
] as const;
export type AddonInstallStage = (typeof ADDON_INSTALL_STAGES)[number];

export const ADDON_UNINSTALL_STAGES = [
  "delete-namespaced",
  "delete-cluster-scoped",
  "delete-crds",
  "delete-namespace",
] as const;
export type AddonUninstallStage = (typeof ADDON_UNINSTALL_STAGES)[number];

export const ADDON_EVENT_STATUSES = ["start", "end", "error"] as const;
export type AddonEventStatus = (typeof ADDON_EVENT_STATUSES)[number];

export const addonEventSchema = z.object({
  id: z.string(),
  stage: z.string(),
  status: z.string(),
  message: z.string().nullable(),
  durationMs: z.number().nullable(),
  occurredAt: z.string(),
});
export type AddonEvent = z.infer<typeof addonEventSchema>;
