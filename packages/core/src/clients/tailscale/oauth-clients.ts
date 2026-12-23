import type {
  TailscaleKeyResponse,
  TailscaleOAuthClient,
  TailscaleOAuthClientCreated,
  TailscaleRequestContext,
} from "./types";

export type CreateOAuthClientInput = {
  description: string;
  scopes: string[];
  tags: string[];
};

export type OAuthClientsModule = {
  // The returned secret is only available at creation time.
  create(input: CreateOAuthClientInput): Promise<TailscaleOAuthClientCreated>;
  list(): Promise<TailscaleOAuthClient[]>;
  delete(keyId: string): Promise<void>;
};

function asOAuthClient(k: TailscaleKeyResponse): TailscaleOAuthClient {
  return {
    id: k.id,
    description: k.description ?? "",
    scopes: k.scopes ?? [],
    tags: k.tags ?? [],
    created: k.created ?? "",
    invalid: k.invalid,
  };
}

export function oauthClientsModule(
  ctx: TailscaleRequestContext,
): OAuthClientsModule {
  const collection = `/tailnet/${ctx.tailnet}/keys`;
  return {
    async create(input) {
      const res = await ctx.request(collection, {
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({
          keyType: "client",
          description: input.description,
          scopes: input.scopes,
          tags: input.tags,
        }),
      });
      const parsed = JSON.parse(res.text) as TailscaleKeyResponse;
      if (!parsed.key) {
        // Tailscale only returns the secret at creation; absence is a
        // protocol violation we cannot recover from.
        throw new Error(
          "Tailscale OAuth client create response missing 'key' field",
        );
      }
      return { id: parsed.id, secret: parsed.key };
    },
    async list() {
      // all=true includes tailnet-owned keys (what trust credentials create);
      // default lists only user-level keys -> empty under OAuth client_credentials.
      const res = await ctx.request(`${collection}?all=true`, {
        method: "GET",
      });
      const parsed = JSON.parse(res.text) as {
        keys?: TailscaleKeyResponse[];
      };
      return (parsed.keys ?? [])
        .filter((k) => k.keyType === "client")
        .map(asOAuthClient);
    },
    async delete(keyId) {
      await ctx.request(`${collection}/${encodeURIComponent(keyId)}`, {
        method: "DELETE",
      });
    },
  };
}
