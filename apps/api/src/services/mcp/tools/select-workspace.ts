import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import { organizationsRepository } from "@aliturki/stackberth-db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ForbiddenError } from "../../../lib/errors";
import { mcpWorkspaceService } from "../../mcp-workspace.service";
import type { McpContext } from "../context";
import { McpToolError, runGuarded } from "./lib/guard";

export function registerSelectWorkspace(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "select_workspace",
    {
      title: "Select workspace",
      description:
        "Set the active workspace (organization) for subsequent tool calls. The caller must be a member; use list_workspaces to see the options.",
      inputSchema: { organizationId: z.string().min(1) },
    },
    ({ organizationId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        try {
          await mcpWorkspaceService.select(ctx.userId, organizationId);
        } catch (err) {
          if (err instanceof ForbiddenError) {
            throw new McpToolError(
              "You are not a member of that workspace, or it no longer exists.",
            );
          }
          throw err;
        }
        const org = await organizationsRepository.getById(organizationId);
        return {
          selected: org
            ? { organizationId: org.id, name: org.name, slug: org.slug }
            : { organizationId },
        };
      }),
  );
}
