import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getProjectOverview } from "../../project-overview.service";
import type { McpContext } from "../context";
import { runGuarded } from "./lib/guard";
import { toManagedServiceView } from "./lib/shape";
import { requireWorkspace } from "./lib/workspace";

export function registerGetProject(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "get_project",
    {
      title: "Get project",
      description:
        "Get one project in the active workspace as a dashboard: its environments, every service (with public URL, deploy status, and runtime rollup), and its managed services (databases). One call instead of listing each resource separately.",
      inputSchema: { projectId: z.string().min(1) },
    },
    ({ projectId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const overview = await getProjectOverview(orgId, projectId);
        return {
          ...overview,
          databases: overview.databases.map(toManagedServiceView),
        };
      }),
  );
}
