import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { serviceDeploysRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toDeployView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetDeploy(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_deploy",
    {
      title: "Get deploy",
      description:
        "Get a single deploy by id in the active workspace: the deployment receipt (status, trigger, message).",
      inputSchema: {
        deployId: z.string().min(1),
      },
    },
    ({ deployId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const row = await serviceDeploysRepository.getById(deployId, orgId);
        if (!row) return { deploy: null };
        return { deploy: toDeployView(row) };
      }),
  );
}
