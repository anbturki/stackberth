import type { TailscaleKeyResponse, TailscaleRequestContext } from "./types";

export type CreateAuthKeyInput = {
  description: string;
  tags: string[];
  reusable?: boolean;
  ephemeral?: boolean;
  preauthorized?: boolean;
  expirySeconds?: number;
};

export type TailscaleAuthKeyCreated = {
  id: string;
  key: string;
  expires?: string;
};

export type TailscaleAuthKeySummary = {
  id: string;
  description: string;
  tags: string[];
  created: string;
  invalid?: boolean;
};

export type ListAuthKeysFilter = {
  // Restrict to keys advertising this tag. Empty -> all auth-keys for tailnet.
  tag?: string;
};

export type AuthKeysModule = {
  create(input: CreateAuthKeyInput): Promise<TailscaleAuthKeyCreated>;
  list(filter?: ListAuthKeysFilter): Promise<TailscaleAuthKeySummary[]>;
  delete(keyId: string): Promise<void>;
};

function asAuthKey(k: TailscaleKeyResponse): TailscaleAuthKeySummary {
  return {
    id: k.id,
    description: k.description ?? "",
    tags: k.tags ?? [],
    created: k.created ?? "",
    invalid: k.invalid,
  };
}

export function authKeysModule(ctx: TailscaleRequestContext): AuthKeysModule {
  const collection = `/tailnet/${ctx.tailnet}/keys`;
  return {
    async create(input) {
      const body = JSON.stringify({
        keyType: "auth",
        description: input.description,
        ...(typeof input.expirySeconds === "number"
          ? { expirySeconds: input.expirySeconds }
          : {}),
        capabilities: {
          devices: {
            create: {
              reusable: input.reusable ?? false,
              ephemeral: input.ephemeral ?? false,
              preauthorized: input.preauthorized ?? true,
              tags: input.tags,
            },
          },
        },
      });
      const res = await ctx.request(collection, {
        method: "POST",
        contentType: "application/json",
        body,
      });
      let parsed: TailscaleKeyResponse & { expires?: string };
      try {
        parsed = JSON.parse(res.text);
      } catch {
        // Don't echo res.text: it could embed parts of our request.
        throw new Error(
          "Tailscale auth-key create returned non-JSON 200 response",
        );
      }
      if (!parsed.key) {
        // Tailscale only returns the secret material at creation; absence
        // is a protocol violation we cannot recover from.
        throw new Error("Tailscale auth-key create response missing 'key'");
      }
      return { id: parsed.id, key: parsed.key, expires: parsed.expires };
    },
    async list(filter) {
      // all=true mirrors oauth-clients.list() - trust credentials see only
      // user-level keys by default, so omitting it yields empty under OAuth
      // client_credentials.
      const res = await ctx.request(`${collection}?all=true`, {
        method: "GET",
      });
      const parsed = JSON.parse(res.text) as {
        keys?: TailscaleKeyResponse[];
      };
      const all = (parsed.keys ?? [])
        .filter((k) => k.keyType === "auth")
        .map(asAuthKey);
      if (!filter?.tag) return all;
      return all.filter((k) => k.tags.includes(filter.tag as string));
    },
    async delete(keyId) {
      await ctx.request(`${collection}/${encodeURIComponent(keyId)}`, {
        method: "DELETE",
      });
    },
  };
}
