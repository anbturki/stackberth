import { describe, expect, it } from "bun:test";
import {
  HttpMethod,
  type KubeConfig,
  RequestContext,
} from "@kubernetes/client-node";
import { accessServiceTokenHeaders } from "../cloudflare/access";
import { loadKubeconfigFromBearer } from "./client";
import { withExtraHeaders } from "./extra-headers";

const CREDS = { clientId: "abc.access", clientSecret: "s3cret" };

function bearerConfig(): KubeConfig {
  return loadKubeconfigFromBearer({
    clusterName: "tenant",
    server: "https://apiserver.example.com",
    caData: "",
    bearerToken: "sa-token",
    skipTLSVerify: true,
  });
}

function withAccess(): KubeConfig {
  return withExtraHeaders(bearerConfig(), accessServiceTokenHeaders(CREDS));
}

// The watch path reads its headers from applyToFetchOptions, which delegates
// straight to applyToHTTPSOptions. Asserting on the latter keeps the headers
// plainly typed instead of behind fetch's HeadersInit union.
async function httpsHeaders(kc: KubeConfig): Promise<Record<string, unknown>> {
  const opts: { headers?: Record<string, unknown> } = {};
  await kc.applyToHTTPSOptions(opts);
  return opts.headers ?? {};
}

describe("accessServiceTokenHeaders", () => {
  it("uses the header names Cloudflare requires", () => {
    expect(accessServiceTokenHeaders(CREDS)).toEqual({
      "CF-Access-Client-Id": "abc.access",
      "CF-Access-Client-Secret": "s3cret",
    });
  });
});

describe("withExtraHeaders", () => {
  it("adds the headers to the watch path", async () => {
    const headers = await httpsHeaders(withAccess());

    expect(headers["CF-Access-Client-Id"]).toBe("abc.access");
    expect(headers["CF-Access-Client-Secret"]).toBe("s3cret");
  });

  it("adds the headers to the generated API client path", async () => {
    const ctx = new RequestContext(
      "https://apiserver.example.com/api/v1",
      HttpMethod.GET,
    );
    await withAccess().applySecurityAuthentication(ctx);

    expect(ctx.getHeaders()["CF-Access-Client-Id"]).toBe("abc.access");
    expect(ctx.getHeaders()["CF-Access-Client-Secret"]).toBe("s3cret");
  });

  it("keeps the kubeconfig's own authorization header", async () => {
    const headers = await httpsHeaders(withAccess());

    expect(headers.Authorization).toBe("Bearer sa-token");
  });

  it("leaves a kubeconfig without extra headers untouched", async () => {
    const headers = await httpsHeaders(bearerConfig());

    expect(headers["CF-Access-Client-Id"]).toBeUndefined();
  });
});
