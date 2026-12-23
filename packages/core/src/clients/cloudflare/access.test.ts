process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5432/test";
process.env.BETTER_AUTH_URL ??= "http://localhost:3601";
process.env.BETTER_AUTH_SECRET ??= "0123456789abcdef0123456789abcdef";
process.env.STACKBERTH_CREDENTIALS_ENC_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcd";

import { afterEach, describe, expect, test } from "bun:test";
import {
  type AccessApplication,
  createAccessApplication,
  createAccessServiceToken,
  deleteAccessApplication,
  findAccessApplicationByHostname,
} from "./access";
import { createCloudflareClient } from "./client";

type FetchCall = { url: string; method: string; body: unknown };

const realFetch = globalThis.fetch;
let lastCall: FetchCall | null = null;

function mockFetchWithResult(result: unknown, status = 200): void {
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    lastCall = {
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    const payload = { success: true, errors: [], messages: [], result };
    return {
      ok: status < 400,
      status,
      text: async () => JSON.stringify(payload),
    };
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  lastCall = null;
});

const ACCOUNT = "acct123";
const client = () => createCloudflareClient("token");

function sentBody(): Record<string, unknown> {
  return (lastCall?.body ?? {}) as Record<string, unknown>;
}

describe("createAccessServiceToken", () => {
  test("posts to the account service-token collection", async () => {
    mockFetchWithResult({ id: "t1", name: "n", client_id: "cid" });
    await createAccessServiceToken(client(), ACCOUNT, "console-cluster-a");

    expect(lastCall?.method).toBe("POST");
    expect(lastCall?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/access/service_tokens`,
    );
    expect(sentBody().name).toBe("console-cluster-a");
  });

  test("omits duration unless given, so Cloudflare's default applies", async () => {
    mockFetchWithResult({ id: "t1", name: "n", client_id: "cid" });
    await createAccessServiceToken(client(), ACCOUNT, "n");
    expect("duration" in sentBody()).toBe(false);

    mockFetchWithResult({ id: "t1", name: "n", client_id: "cid" });
    await createAccessServiceToken(client(), ACCOUNT, "n", "8760h");
    expect(sentBody().duration).toBe("8760h");
  });

  test("surfaces the one-time client_secret to the caller", async () => {
    mockFetchWithResult({
      id: "t1",
      name: "n",
      client_id: "cid",
      client_secret: "shhh",
    });
    const token = await createAccessServiceToken(client(), ACCOUNT, "n");
    expect(token.client_secret).toBe("shhh");
  });
});

describe("createAccessApplication", () => {
  test("binds a self_hosted app to the hostname with an inline policy", async () => {
    mockFetchWithResult({ id: "a1", name: "n", domain: "h" });
    await createAccessApplication(client(), ACCOUNT, {
      name: "cluster-a apiserver",
      hostname: "apiserver-cluster-a.example.com",
      serviceTokenId: "t1",
    });

    const body = sentBody();
    expect(lastCall?.method).toBe("POST");
    expect(lastCall?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/access/apps`,
    );
    expect(body.type).toBe("self_hosted");
    expect(body.domain).toBe("apiserver-cluster-a.example.com");
  });

  // The decision is the whole point of the policy: any value other than
  // non_identity makes Access redirect to an identity-provider login, which a
  // machine caller cannot complete.
  test("uses the non_identity decision and admits only the given token", async () => {
    mockFetchWithResult({ id: "a1", name: "n", domain: "h" });
    await createAccessApplication(client(), ACCOUNT, {
      name: "cluster-a apiserver",
      hostname: "apiserver-cluster-a.example.com",
      serviceTokenId: "t1",
    });

    const policies = sentBody().policies as Array<Record<string, unknown>>;
    expect(policies).toHaveLength(1);
    const [policy] = policies;
    expect(policy?.decision).toBe("non_identity");
    expect(policy?.include).toEqual([{ service_token: { token_id: "t1" } }]);
  });

  test("omits session_duration unless given", async () => {
    mockFetchWithResult({ id: "a1", name: "n", domain: "h" });
    await createAccessApplication(client(), ACCOUNT, {
      name: "n",
      hostname: "h",
      serviceTokenId: "t1",
    });
    expect("session_duration" in sentBody()).toBe(false);
  });
});

describe("deleteAccessApplication", () => {
  test("reports not_found instead of throwing, so teardown stays idempotent", async () => {
    globalThis.fetch = (async () => ({
      ok: false,
      status: 404,
      text: async () => "missing",
    })) as unknown as typeof fetch;

    expect(await deleteAccessApplication(client(), ACCOUNT, "a1")).toBe(
      "not_found",
    );
  });

  test("propagates errors that are not a missing resource", async () => {
    globalThis.fetch = (async () => ({
      ok: false,
      status: 500,
      text: async () => "boom",
    })) as unknown as typeof fetch;

    expect(deleteAccessApplication(client(), ACCOUNT, "a1")).rejects.toThrow();
  });
});

describe("findAccessApplicationByHostname", () => {
  const apps: AccessApplication[] = [
    { id: "a1", name: "other", domain: "other.example.com" },
    { id: "a2", name: "wanted", domain: "apiserver-b.example.com" },
  ];

  test("matches on exact hostname so a retried bringup reuses the app", async () => {
    mockFetchWithResult(apps);
    const found = await findAccessApplicationByHostname(
      client(),
      ACCOUNT,
      "apiserver-b.example.com",
    );
    expect(found?.id).toBe("a2");
  });

  test("returns null when no application serves the hostname", async () => {
    mockFetchWithResult(apps);
    const found = await findAccessApplicationByHostname(
      client(),
      ACCOUNT,
      "absent.example.com",
    );
    expect(found).toBeNull();
  });
});
