import { auth } from "@aliturki/stackberth-auth";
import { isSignedConsentQuery } from "@aliturki/stackberth-auth/mcp";
import {
  MCP_SCOPE_VALUES,
  type McpScope,
} from "@aliturki/stackberth-common/constants";
import * as z from "zod";
import { NotFoundError } from "../lib/errors";
import { mcpWorkspaceService } from "./mcp-workspace.service";

const consentQuerySchema = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  scope: z.string().default(""),
});

type OauthClient = { name: string | null };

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
    signedQuery: string,
  ): Promise<PendingConsent> {
    if (!(await isSignedConsentQuery(signedQuery))) {
      throw new NotFoundError("Consent request");
    }
    const parsed = consentQuerySchema.safeParse(
      Object.fromEntries(new URLSearchParams(signedQuery)),
    );
    if (!parsed.success) throw new NotFoundError("Consent request");
    const request = parsed.data;
    const scopes = request.scope.split(" ");
    const { adapter } = await auth.$context;
    const client = await adapter.findOne<OauthClient>({
      model: "oauthClient",
      where: [{ field: "clientId", value: request.client_id }],
    });
    if (!client) throw new NotFoundError("Consent request");
    const [workspaces, selectedWorkspaceId] = await Promise.all([
      mcpWorkspaceService.listWorkspaces(userId),
      mcpWorkspaceService.resolveActive(userId),
    ]);
    return {
      clientName: client.name ?? "Unnamed application",
      redirectTo: describeRedirect(request.redirect_uri),
      scopes: MCP_SCOPE_VALUES.filter((s) => scopes.includes(s)),
      workspaces: workspaces.map(({ organizationId, name }) => ({
        id: organizationId,
        name,
      })),
      selectedWorkspaceId,
    };
  },
};
