import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { organization, user } from "./auth";

// Per-user active MCP workspace (org). The OAuth token has no org claim, so
// tools resolve the workspace from this row; membership is re-checked per call
// and afterRemoveMember clears stale rows, so it is a pointer, not an authz gate.
export const mcpWorkspaceSelection = pgTable("mcp_workspace_selection", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type McpWorkspaceSelectionRow =
  typeof mcpWorkspaceSelection.$inferSelect;
