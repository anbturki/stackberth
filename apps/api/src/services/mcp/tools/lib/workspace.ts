import type { McpContext } from "../../context";
import { McpToolError } from "./guard";

// Resource tools need a selected workspace; the token carries no org claim.
export function requireWorkspace(ctx: McpContext): string {
  if (!ctx.organizationId) {
    throw new McpToolError(
      "No workspace selected. Call select_workspace first (list_workspaces shows your options).",
    );
  }
  return ctx.organizationId;
}
