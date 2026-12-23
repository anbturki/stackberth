import {
  mcpWorkspaceSelectionRepository,
  membersRepository,
  type WorkspaceRow,
} from "@aliturki/stackberth-db";
import { ForbiddenError } from "../lib/errors";

export const mcpWorkspaceService = {
  listWorkspaces(userId: string): Promise<WorkspaceRow[]> {
    return membersRepository.findOrgsForUser(userId);
  },

  async select(userId: string, organizationId: string): Promise<void> {
    if (!(await membersRepository.isMember(userId, organizationId))) {
      throw new ForbiddenError("error.mcp_workspace_not_member");
    }
    await mcpWorkspaceSelectionRepository.set(userId, organizationId);
  },

  current(userId: string): Promise<string | null> {
    return mcpWorkspaceSelectionRepository.get(userId);
  },

  // Re-checks membership every call so a dangling selection self-heals to null.
  async resolveActive(userId: string): Promise<string | null> {
    const organizationId = await mcpWorkspaceSelectionRepository.get(userId);
    if (!organizationId) return null;
    if (!(await membersRepository.isMember(userId, organizationId))) {
      await mcpWorkspaceSelectionRepository.clear(userId, organizationId);
      return null;
    }
    return organizationId;
  },
};
