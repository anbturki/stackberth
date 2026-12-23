import {
  CloudflareApiFailureError,
  type CloudflareEnvelope,
  CloudflareHttpError,
} from "./types";

const CF_API_BASE = "https://api.cloudflare.com/client/v4";

type RequestInit = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
};

export type CloudflareClient = {
  request<T>(path: string, init?: RequestInit): Promise<T>;
};

export function createCloudflareClient(apiToken: string): CloudflareClient {
  return {
    async request<T>(path: string, init: RequestInit = {}): Promise<T> {
      const url = `${CF_API_BASE}${path}`;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiToken}`,
        Accept: "application/json",
        ...(init.headers ?? {}),
      };
      const body = init.body ? JSON.stringify(init.body) : undefined;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetch(url, {
        method: init.method ?? "GET",
        headers,
        body,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new CloudflareHttpError(
          res.status,
          init.method ?? "GET",
          path,
          text,
        );
      }
      const parsed = JSON.parse(text) as CloudflareEnvelope<T>;
      if (!parsed.success) {
        throw new CloudflareApiFailureError(
          init.method ?? "GET",
          path,
          parsed.errors ?? [],
        );
      }
      return parsed.result;
    },
  };
}
