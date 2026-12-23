import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { OrgId } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  orgsWithSpendCaps,
  reconcileSpendCapsForOrg,
} from "../../spend-cap-reconciler.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";

export function registerReconcileSpendCaps(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "reconcile_spend_caps",
    {
      title: "Reconcile spend caps",
      description:
        "Evaluate spend caps and pause or resume workspaces at their hard cap. dryRun=true (default) returns the pause/resume plan and mutates nothing; dryRun=false stops the workspace's apps (scale to zero) when a capped meter with pause-at-cap is reached, and resumes them when the breach clears. Omit organizationId to sweep every org that has a cap. Requires the admin capability.",
      inputSchema: {
        organizationId: z.string().min(1).optional(),
        dryRun: z.boolean().default(true),
      },
    },
    ({ organizationId, dryRun }) =>
      runGuarded(ctx, MCP_SCOPES.admin, async () => {
        const orgIds = organizationId
          ? [organizationId as OrgId]
          : await orgsWithSpendCaps();
        const results = [];
        for (const orgId of orgIds) {
          results.push(await reconcileSpendCapsForOrg(orgId, { dryRun }));
        }
        return { results };
      }),
  );
}
