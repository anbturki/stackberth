process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5432/test";
process.env.BETTER_AUTH_URL ??= "http://localhost:3601";
process.env.BETTER_AUTH_SECRET ??= "0123456789abcdef0123456789abcdef";
process.env.STACKBERTH_CREDENTIALS_ENC_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcd";

import { afterEach, describe, expect, test } from "bun:test";
import { SERVICE_CUSTOM_DOMAIN_DCV_METHODS } from "@aliturki/stackberth-common/constants";
import { createCloudflareClient } from "./client";
import {
  CF_HOSTNAME_SSL_METHOD,
  type CustomHostname,
  createCustomHostname,
  dcvMethodToCfSslMethod,
} from "./custom-hostnames";

type FetchCall = { url: string; method: string; body: unknown };

const realFetch = globalThis.fetch;
let lastCall: FetchCall | null = null;

function mockFetchWithResult(result: unknown): void {
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    lastCall = {
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    const payload = { success: true, errors: [], messages: [], result };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
    };
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  lastCall = null;
});

const ZONE = "zone123";

describe("dcvMethodToCfSslMethod", () => {
  test("delegated DCV rides ssl.method txt", () => {
    expect(
      dcvMethodToCfSslMethod(SERVICE_CUSTOM_DOMAIN_DCV_METHODS.DELEGATED),
    ).toBe(CF_HOSTNAME_SSL_METHOD.txt);
  });

  test("plain txt DCV rides ssl.method txt", () => {
    expect(dcvMethodToCfSslMethod(SERVICE_CUSTOM_DOMAIN_DCV_METHODS.TXT)).toBe(
      CF_HOSTNAME_SSL_METHOD.txt,
    );
  });
});

describe("createCustomHostname", () => {
  const client = createCloudflareClient("token");

  test("POSTs to the zone custom_hostnames path with dv + ubiquitous bundle", async () => {
    mockFetchWithResult({
      id: "ch1",
      hostname: "app.customer.com",
      status: "pending",
    });
    await createCustomHostname(client, ZONE, "app.customer.com");

    expect(lastCall?.method).toBe("POST");
    expect(lastCall?.url).toBe(
      `https://api.cloudflare.com/client/v4/zones/${ZONE}/custom_hostnames`,
    );
    expect(lastCall?.body).toMatchObject({
      hostname: "app.customer.com",
      ssl: { method: "txt", type: "dv", bundle_method: "ubiquitous" },
    });
  });

  test("defaults ssl.method from config DCV method (delegated -> txt)", async () => {
    mockFetchWithResult({
      id: "ch1",
      hostname: "a.example.com",
      status: "pending",
    });
    await createCustomHostname(client, ZONE, "a.example.com");
    const body = lastCall?.body as { ssl: { method: string } };
    expect(body.ssl.method).toBe(CF_HOSTNAME_SSL_METHOD.txt);
  });

  test("honors an explicit sslMethod override", async () => {
    mockFetchWithResult({
      id: "ch1",
      hostname: "a.example.com",
      status: "pending",
    });
    await createCustomHostname(client, ZONE, "a.example.com", {
      sslMethod: CF_HOSTNAME_SSL_METHOD.http,
    });
    const body = lastCall?.body as { ssl: { method: string } };
    expect(body.ssl.method).toBe("http");
  });

  test("includes custom_origin_server and custom_metadata only when provided", async () => {
    mockFetchWithResult({
      id: "ch1",
      hostname: "a.example.com",
      status: "pending",
    });
    await createCustomHostname(client, ZONE, "a.example.com", {
      customOriginServer: "app-x.example.com",
      customMetadata: { orgId: "org1", serviceId: "svc1" },
    });
    expect(lastCall?.body).toMatchObject({
      custom_origin_server: "app-x.example.com",
      custom_metadata: { orgId: "org1", serviceId: "svc1" },
    });
  });

  test("omits custom_origin_server / custom_metadata when absent", async () => {
    mockFetchWithResult({
      id: "ch1",
      hostname: "a.example.com",
      status: "pending",
    });
    await createCustomHostname(client, ZONE, "a.example.com");
    const body = lastCall?.body as Record<string, unknown>;
    expect(body).not.toHaveProperty("custom_origin_server");
    expect(body).not.toHaveProperty("custom_metadata");
  });

  test("parses status + ssl + ownership + verification fields from the response", async () => {
    const result: CustomHostname = {
      id: "ch1",
      hostname: "app.customer.com",
      status: "pending",
      verification_errors: ["none yet"],
      ownership_verification: {
        name: "_cf-custom-hostname.app.customer.com",
        type: "TXT",
        value: "abc123",
      },
      ssl: {
        status: "pending_validation",
        validation_records: [
          { txt_name: "_acme-challenge.app.customer.com", txt_value: "xyz" },
        ],
        validation_errors: [{ message: "waiting for DNS" }],
      },
    };
    mockFetchWithResult(result);
    const parsed = await createCustomHostname(client, ZONE, "app.customer.com");

    expect(parsed.status).toBe("pending");
    expect(parsed.ssl?.status).toBe("pending_validation");
    expect(parsed.ssl?.validation_records?.[0]?.txt_name).toBe(
      "_acme-challenge.app.customer.com",
    );
    expect(parsed.ssl?.validation_errors?.[0]?.message).toBe("waiting for DNS");
    expect(parsed.ownership_verification?.value).toBe("abc123");
    expect(parsed.verification_errors?.[0]).toBe("none yet");
  });
});
