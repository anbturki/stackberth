import { MCP_SCOPES, METER_KINDS } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { spendCapService } from "../../spend-cap.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRemoveSpendCap(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "remove_spend_cap",
    {
      title: "Remove spend cap",
      description:
        "Remove the self-imposed spend cap from one meter for the active workspace (compute, memory, build-minutes, egress, object-storage). The meter goes back to alert-free, uncapped by your own budget. `removed` is false when there was no cap to remove.",
      inputSchema: z.object({ meterKind: z.enum(METER_KINDS) }).shape,
    },
    ({ meterKind }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return { removed: await spendCapService.clear(orgId, meterKind) };
      }),
  );
}
