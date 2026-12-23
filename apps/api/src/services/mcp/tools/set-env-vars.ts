import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  envVarKeySchema,
  upsertServiceEnvVarSchema,
} from "@aliturki/stackberth-common/schemas";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { environmentEnvVarService } from "../../environment-env-var.service";
import { projectEnvVarService } from "../../project-env-var.service";
import { serviceEnvVarService } from "../../service-env-var.service";
import type { McpContext } from "../context";
import { ENV_VAR_LEVELS, type EnvVarLevel } from "./lib/env-vars";
import { runGuarded } from "./lib/guard";
import { requireWorkspace } from "./lib/workspace";

type Upsert = z.infer<typeof upsertServiceEnvVarSchema>;

function applyByLevel(
  level: EnvVarLevel,
  orgId: string,
  targetId: string,
  upserts: Upsert[],
  deletes: string[],
  environmentId?: string,
): Promise<{ applied: number; deleted: number }> {
  switch (level) {
    case "project":
      return projectEnvVarService.applyBatch(orgId, targetId, {
        upserts,
        deletes,
      });
    case "environment":
      return environmentEnvVarService.applyBatch(orgId, targetId, {
        upserts,
        deletes,
      });
    case "service":
      return serviceEnvVarService.applyBatch(orgId, targetId, {
        upserts,
        deletes,
        environmentId,
      });
  }
}

export function registerSetEnvVars(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "set_env_vars",
    {
      title: "Set env vars",
      description:
        "Batch upsert and/or delete environment variables at a given scope. targetId is the project / environment / service id for the chosen level. environmentId (service level only) picks a non-prod env; defaults to the service's production env. scope (runtime/build/both) controls where each var materialises.",
      inputSchema: {
        level: z.enum(ENV_VAR_LEVELS),
        targetId: z.string().min(1),
        environmentId: z.string().optional(),
        upserts: z.array(upsertServiceEnvVarSchema).default([]),
        deletes: z.array(envVarKeySchema).default([]),
      },
    },
    ({ level, targetId, environmentId, upserts, deletes }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const result = await applyByLevel(
          level,
          orgId,
          targetId,
          upserts,
          deletes,
          environmentId,
        );
        return { level, ...result };
      }),
  );
}
