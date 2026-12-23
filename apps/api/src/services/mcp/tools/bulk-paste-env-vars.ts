import { MCP_SCOPES } from "@aliturki/stackberth-common/constants";
import {
  SERVICE_ENV_VAR_SCOPE,
  serviceEnvVarScopeSchema,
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

type PasteResult = { added: string[]; updated: string[]; unchanged: string[] };

function pasteByLevel(
  level: EnvVarLevel,
  orgId: string,
  targetId: string,
  text: string,
  isSecret: boolean,
  scope: z.infer<typeof serviceEnvVarScopeSchema>,
  environmentId?: string,
): Promise<PasteResult> {
  switch (level) {
    case "project":
      return projectEnvVarService.bulkPaste(orgId, targetId, {
        text,
        isSecret,
      });
    case "environment":
      return environmentEnvVarService.bulkPaste(orgId, targetId, {
        text,
        isSecret,
      });
    case "service":
      return serviceEnvVarService.bulkPaste(orgId, targetId, {
        text,
        isSecret,
        scope,
        environmentId,
      });
  }
}

export function registerBulkPasteEnvVars(
  server: McpServer,
  ctx: McpContext,
): void {
  server.registerTool(
    "bulk_paste_env_vars",
    {
      title: "Bulk paste env vars",
      description:
        "Apply a `.env`-style block of KEY=VALUE lines at a given scope, returning the added / updated / unchanged keys. targetId is the project / environment / service id for the chosen level. scope + environmentId apply at the service level only.",
      inputSchema: {
        level: z.enum(ENV_VAR_LEVELS),
        targetId: z.string().min(1),
        environmentId: z.string().optional(),
        text: z.string().min(1),
        isSecret: z.boolean().default(true),
        scope: serviceEnvVarScopeSchema.default(SERVICE_ENV_VAR_SCOPE.RUNTIME),
      },
    },
    ({ level, targetId, environmentId, text, isSecret, scope }) =>
      runGuarded(ctx, MCP_SCOPES.write, async () => {
        const orgId = requireWorkspace(ctx);
        const result = await pasteByLevel(
          level,
          orgId,
          targetId,
          text,
          isSecret,
          scope,
          environmentId,
        );
        return { level, ...result };
      }),
  );
}
