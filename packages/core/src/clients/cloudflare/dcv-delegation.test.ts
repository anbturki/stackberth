import { afterEach, describe, expect, test } from "bun:test";
import { createCloudflareClient } from "./client";
import { getDcvDelegationUuid } from "./dcv-delegation";

const realFetch = globalThis.fetch;
let lastUrl: string | null = null;
let lastMethod: string | null = null;

function mockFetchWithResult(result: unknown): void {
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    lastUrl = String(input);
    lastMethod = init?.method ?? "GET";
    const payload = { success: true, errors: [], messages: [], result };
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  lastUrl = null;
  lastMethod = null;
});

describe("getDcvDelegationUuid", () => {
  const client = createCloudflareClient("token");

  test("GETs the zone dcv_delegation/uuid path and returns the uuid", async () => {
    mockFetchWithResult({ uuid: "delegation-uuid-1" });
    const uuid = await getDcvDelegationUuid(client, "zone123");

    expect(lastMethod).toBe("GET");
    expect(lastUrl).toBe(
      "https://api.cloudflare.com/client/v4/zones/zone123/dcv_delegation/uuid",
    );
    expect(uuid).toBe("delegation-uuid-1");
  });

  test("returns undefined when the result carries no uuid", async () => {
    mockFetchWithResult({});
    expect(await getDcvDelegationUuid(client, "zone123")).toBeUndefined();
  });
});
