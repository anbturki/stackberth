export const TAILSCALE_API_BASE = "https://api.tailscale.com/api/v2";

export class TailscaleHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly method: string,
    public readonly path: string,
    public readonly body: string,
  ) {
    super(
      `Tailscale API ${method} ${path} -> ${status}: ${body.slice(0, 400)}`,
    );
    this.name = "TailscaleHttpError";
  }
}

export type TailscaleAccessToken = {
  access_token: string;
  token_type: string;
  expires_in: number;
};

export type TailscalePolicyFile = {
  etag: string;
  content: string;
};

export type TailscaleOAuthClient = {
  id: string;
  description: string;
  scopes: string[];
  tags: string[];
  created: string;
  invalid?: boolean;
};

export type TailscaleOAuthClientCreated = {
  id: string;
  secret: string;
};

type TailscaleKeyCapabilities = {
  devices?: {
    create?: {
      reusable?: boolean;
      ephemeral?: boolean;
      preauthorized?: boolean;
      tags?: string[];
    };
  };
};

export type TailscaleKeyResponse = {
  id: string;
  key?: string;
  keyType: "auth" | "client" | "api" | "federated";
  description?: string;
  scopes?: string[];
  tags?: string[];
  created?: string;
  invalid?: boolean;
  capabilities?: TailscaleKeyCapabilities;
};

export type RawRequestInit = {
  method?: string;
  body?: string | URLSearchParams;
  headers?: Record<string, string>;
  accept?: string;
  contentType?: string;
};

export type RawResponse = {
  status: number;
  headers: Headers;
  text: string;
};

export type TailscaleRequestContext = {
  tailnet: string;
  request(path: string, init?: RawRequestInit): Promise<RawResponse>;
};
