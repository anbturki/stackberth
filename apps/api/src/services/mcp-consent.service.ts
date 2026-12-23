import { auth } from "@aliturki/stackberth-auth";
import {
  MCP_SCOPE_VALUES,
  type McpScope,
} from "@aliturki/stackberth-common/constants";
import * as z from "zod";
import { NotFoundError } from "../lib/errors";
import { mcpWorkspaceService } from "./mcp-workspace.service";

const pendingConsentSchema = z.object({
  clientId: z.string(),
  redirectURI: z.string(),
  scope: z.array(z.string()),
  userId: z.string(),
  requireConsent: z.literal(true),
});

type OauthApplication = { name: string | null };

export type PendingConsent = {
  clientName: string;
  redirectTo: string;
  scopes: McpScope[];
  workspaces: { id: string; name: string }[];
  selectedWorkspaceId: string | null;
};

// Loopback and custom-scheme redirects have no meaningful host to show.
function describeRedirect(redirectUri: string): string {
  const url = new URL(redirectUri);
  return url.host.length > 0 ? `${url.protocol}//${url.host}` : url.protocol;
}

export const mcpConsentService = {
  async getPending(
    userId: string,
    consentCode: string,
  ): Promise<PendingConsent> {
    const context = await auth.$context;
    const row =
      await context.internalAdapter.findVerificationValue(consentCode);
    if (!row || row.expiresAt < new Date()) {
      throw new NotFoundError("Consent request");
    }
    const parsed = pendingConsentSchema.safeParse(JSON.parse(row.value));
    if (!parsed.success || parsed.data.userId !== userId) {
      throw new NotFoundError("Consent request");
    }
    const client = await context.adapter.findOne<OauthApplication>({
      model: "oauthApplication",
      where: [{ field: "clientId", value: parsed.data.clientId }],
    });
    if (!client) throw new NotFoundError("Consent request");
    const [workspaces, selectedWorkspaceId] = await Promise.all([
      mcpWorkspaceService.listWorkspaces(userId),
      mcpWorkspaceService.resolveActive(userId),
    ]);
    return {
      clientName: client.name ?? "Unnamed application",
      redirectTo: describeRedirect(parsed.data.redirectURI),
      scopes: MCP_SCOPE_VALUES.filter((s) => parsed.data.scope.includes(s)),
      workspaces: workspaces.map(({ organizationId, name }) => ({
        id: organizationId,
        name,
      })),
      selectedWorkspaceId,
    };
  },
};
