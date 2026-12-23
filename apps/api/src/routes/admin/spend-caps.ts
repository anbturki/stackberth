import type { OrgId } from "@aliturki/stackberth-common/schemas";
import { Elysia } from "elysia";
import * as z from "zod";
import { adminPlugin } from "../../plugins/admin.plugin";
import {
  orgsWithSpendCaps,
  reconcileSpendCapsForOrg,
  type SpendCapReconcileResult,
} from "../../services/spend-cap-reconciler.service";

// Platform-admin trigger for spend-cap enforcement. dryRun=true
// (default) computes the pause/resume plan and mutates nothing; dryRun=false
// stops/resumes the workspace's apps. Omit orgId to sweep every org that has a
// cap. There is no periodic tick yet - this is the deliberate, default-off entry
// point (the auto-sweep lands as a pure add).
export const adminSpendCapsRoute = new Elysia({
  prefix: "/api/admin/spend-caps",
  tags: ["admin"],
})
  .use(adminPlugin)
  .post(
    "/reconcile",
    async ({ body }): Promise<{ results: SpendCapReconcileResult[] }> => {
      const orgIds = body.orgId
        ? [body.orgId as OrgId]
        : await orgsWithSpendCaps();
      const results: SpendCapReconcileResult[] = [];
      for (const orgId of orgIds) {
        results.push(
          await reconcileSpendCapsForOrg(orgId, { dryRun: body.dryRun }),
        );
      }
      return { results };
    },
    {
      requirePlatformAdmin: true,
      body: z.object({
        orgId: z.string().min(1).optional(),
        dryRun: z.boolean().default(true),
      }),
      detail: {
        summary:
          "Evaluate spend caps and pause/resume workspaces at their hard cap. dryRun=true returns the plan; dryRun=false stops/resumes apps. Omit orgId to sweep all capped orgs. Admin.",
        security: [{ bearerAuth: [] }],
      },
    },
  );
