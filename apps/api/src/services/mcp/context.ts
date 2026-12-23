import type { McpSession } from "@aliturki/stackberth-auth/mcp";
import {
  PLATFORM_ADMIN_ROLE,
  PLATFORM_USER_ROLE,
  type PlatformRole,
} from "@aliturki/stackberth-common/constants";
import { usersRepository } from "@aliturki/stackberth-db";
import { mcpWorkspaceService } from "../mcp-workspace.service";

// organizationId is null until the user selects a workspace; platformRole is
// read from the DB (the token carries no role claim) to double-gate admin.
export type McpContext = {
  userId: string;
  email: string | null;
  platformRole: PlatformRole;
  scopes: string[];
  organizationId: string | null;
};

export async function resolveMcpContext(
  session: McpSession,
): Promise<McpContext> {
  const [organizationId, identity] = await Promise.all([
    mcpWorkspaceService.resolveActive(session.userId),
    usersRepository.getById(session.userId),
  ]);
  return {
    userId: session.userId,
    email: identity?.email ?? null,
    platformRole:
      identity?.role === PLATFORM_ADMIN_ROLE
        ? PLATFORM_ADMIN_ROLE
        : PLATFORM_USER_ROLE,
    organizationId,
    scopes: session.scopes ? session.scopes.split(" ").filter(Boolean) : [],
  };
}
