import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { environmentEnvVarService } from "../../environment-env-var.service";
import { projectEnvVarService } from "../../project-env-var.service";
import { serviceEnvVarService } from "../../service-env-var.service";
import type { McpContext } from "../context";
import { ENV_VAR_LEVELS, type EnvVarLevel } from "./lib/env-vars";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

// reveal is forced false: secrets are never returned over MCP.
function listByLevel(
  level: EnvVarLevel,
  orgId: string,
  targetId: string,
  environmentId?: string,
): Promise<unknown> {
  switch (level) {
    case "project":
      return projectEnvVarService.list(orgId, targetId, { reveal: false });
    case "environment":
      return environmentEnvVarService.list(orgId, targetId, { reveal: false });
    case "service":
      return serviceEnvVarService.list(orgId, targetId, {
        reveal: false,
        environmentId,
      });
  }
}

export function registerListEnvVars(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_env_vars",
    {
      title: "List env vars",
      description:
        "List environment variables at a given scope. targetId is the project / environment / service id for the chosen level. Secret values are always masked (null); a separate write-gated tool is required to read them.",
      inputSchema: {
        level: z.enum(ENV_VAR_LEVELS),
        targetId: z.string().min(1),
        environmentId: z.string().optional(),
      },
    },
    ({ level, targetId, environmentId }) =>
      runGuarded(ctx, MCP_SCOPES.read, async () => {
        const orgId = requireWorkspace(ctx);
        const envVars = await listByLevel(
          level,
          orgId,
          targetId,
          environmentId,
        );
        return { level, envVars };
      }),
  );
}
