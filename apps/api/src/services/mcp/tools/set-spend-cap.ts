import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { spendCapInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { spendCapService } from "../../spend-cap.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerSetSpendCap(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "set_spend_cap",
    {
      title: "Set spend cap",
      description:
        "Set a self-imposed spend cap on one meter for the active workspace (opt-in ceiling, distinct from the plan limit - the point YOU choose to stop). meterKind is one of compute, memory, build-minutes, egress, object-storage; capAmount is the ceiling in that meter's canonical unit (vcpu-hour for compute, byte-hour for memory, minute for builds, byte for storage/egress), matching the limit reported by get_usage. You are alerted at 50/75/100% of the cap. pauseAtCap defaults false: leave it off to only alert, or set it true to also pause (scale to zero) the workspace's apps when the cap is reached. Setting a cap on a meter that already has one replaces it. Read current caps + usage via get_usage.",
      inputSchema: spendCapInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await spendCapService.set(orgId, input);
        return {
          meterKind: row.meterKind,
          capAmount: row.capAmount,
          pauseAtCap: row.pauseAtCap,
        };
      }),
  );
}
