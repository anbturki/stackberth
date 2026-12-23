import {
  MCP_SCOPES,
  type McpScope,
  PLATFORM_ADMIN_ROLE,
} from "@aliturki/stackberth-common/constants";
import type { McpContext } from "./context";

const SCOPE_RANK: Record<McpScope, number> = {
  [MCP_SCOPES.read]: 1,
  [MCP_SCOPES.write]: 2,
  [MCP_SCOPES.admin]: 3,
};

function grantedRank(scopes: string[]): number {
  let rank = 0;
  for (const s of scopes) {
    const r = SCOPE_RANK[s as McpScope];
    if (r && r > rank) rank = r;
  }
  return rank;
}

export type Capabilities = { read: boolean; write: boolean; admin: boolean };

// Higher tier satisfies lower (write implies read). admin is double-gated:
// scope AND platform-admin role.
export function capabilities(ctx: McpContext): Capabilities {
  const rank = grantedRank(ctx.scopes);
  return {
    read: rank >= SCOPE_RANK[MCP_SCOPES.read],
    write: rank >= SCOPE_RANK[MCP_SCOPES.write],
    admin:
      rank >= SCOPE_RANK[MCP_SCOPES.admin] &&
      ctx.platformRole === PLATFORM_ADMIN_ROLE,
  };
}

export class McpCapabilityError extends Error {
  constructor(required: McpScope) {
    super(`This operation requires the '${required}' capability.`);
    this.name = "McpCapabilityError";
  }
}

export function assertCapability(ctx: McpContext, required: McpScope): void {
  const caps = capabilities(ctx);
  const satisfied: Record<McpScope, boolean> = {
    [MCP_SCOPES.read]: caps.read,
    [MCP_SCOPES.write]: caps.write,
    [MCP_SCOPES.admin]: caps.admin,
  };
  if (!satisfied[required]) throw new McpCapabilityError(required);
}
