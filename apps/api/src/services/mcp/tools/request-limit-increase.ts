import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { limitIncreaseRequestInputSchema } from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { limitIncreaseService } from "../../limit-increase.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

export function registerRequestLimitIncrease(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "request_limit_increase",
    {
      title: "Request limit increase",
      description:
        "Request an increase to a usage limit for the active workspace. Optionally name the meter (compute, memory, build-minutes, egress, object-storage) and a requestedLimit - the desired new limit in that meter's canonical unit (vcpu-hour for compute, byte-hour for memory, minute for builds, byte for storage/egress), matching the limit reported by get_usage. The note carries the justification. A platform admin reviews the request out of band.",
      inputSchema: limitIncreaseRequestInputSchema.shape,
    },
    (input) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        return limitIncreaseService.create(orgId, ctx.userId, input);
      }),
  );
}
