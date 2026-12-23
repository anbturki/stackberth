import { afterEach, describe, expect, test } from "bun:test";
import { createCloudflareClient } from "./client";
import { getFallbackOrigin, setFallbackOrigin } from "./fallback-origin";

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
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  lastCall = null;
});

const ZONE = "zone123";
const FALLBACK_PATH = `https://api.cloudflare.com/client/v4/zones/${ZONE}/custom_hostnames/fallback_origin`;

describe("fallback origin", () => {
  const client = createCloudflareClient("token");

  test("getFallbackOrigin GETs the fallback_origin path and parses origin + status", async () => {
    mockFetchWithResult({ origin: "fallback.example.com", status: "active" });
    const fo = await getFallbackOrigin(client, ZONE);

    expect(lastCall?.method).toBe("GET");
    expect(lastCall?.url).toBe(FALLBACK_PATH);
    expect(fo.origin).toBe("fallback.example.com");
    expect(fo.status).toBe("active");
  });

  test("setFallbackOrigin PUTs { origin } and parses the response", async () => {
    mockFetchWithResult({
      origin: "fallback.example.com",
      status: "pending_deployment",
    });
    const fo = await setFallbackOrigin(client, ZONE, "fallback.example.com");

    expect(lastCall?.method).toBe("PUT");
    expect(lastCall?.url).toBe(FALLBACK_PATH);
    expect(lastCall?.body).toEqual({ origin: "fallback.example.com" });
    expect(fo.status).toBe("pending_deployment");
  });
});
