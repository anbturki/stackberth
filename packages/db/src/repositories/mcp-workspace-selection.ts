import { and, eq } from "drizzle-orm";
import { getDb } from "../client";
import { mcpWorkspaceSelection } from "../schema/mcp-workspace-selection";

export const mcpWorkspaceSelectionRepository = {
  async get(userId: string): Promise<string | null> {
    const db = getDb();
    const [row] = await db
      .select({ organizationId: mcpWorkspaceSelection.organizationId })
      .from(mcpWorkspaceSelection)
      .where(eq(mcpWorkspaceSelection.userId, userId))
      .limit(1);
    return row?.organizationId ?? null;
  },

  async set(userId: string, organizationId: string): Promise<void> {
    const db = getDb();
    await db
      .insert(mcpWorkspaceSelection)
      .values({ userId, organizationId, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: mcpWorkspaceSelection.userId,
        set: { organizationId, updatedAt: new Date() },
      });
  },

  // Scoped to userId+orgId so removal from org B never wipes a selection of org A.
  async clear(userId: string, organizationId: string): Promise<void> {
    const db = getDb();
    await db
      .delete(mcpWorkspaceSelection)
      .where(
        and(
          eq(mcpWorkspaceSelection.userId, userId),
          eq(mcpWorkspaceSelection.organizationId, organizationId),
        ),
      );
  },
};
