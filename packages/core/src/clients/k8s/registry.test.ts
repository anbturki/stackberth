import { describe, expect, it } from "bun:test";
import { createHostClusterClientRegistry } from "./registry";

const KUBECONFIG = `apiVersion: v1
kind: Config
clusters:
  - name: tenant
    cluster:
      server: https://apiserver.example.com
      insecure-skip-tls-verify: true
users:
  - name: tenant
    user:
      token: sa-token
contexts:
  - name: tenant
    context:
      cluster: tenant
      user: tenant
current-context: tenant
`;

const ACCESS_HEADERS = {
  "CF-Access-Client-Id": "abc.access",
  "CF-Access-Client-Secret": "s3cret",
};

async function headersFor(
  source: Parameters<
    typeof createHostClusterClientRegistry
  >[0]["loadKubeconfigForCluster"] extends (id: string) => Promise<infer S>
    ? S
    : never,
): Promise<Record<string, unknown>> {
  const registry = createHostClusterClientRegistry({
    loadKubeconfigForCluster: async () => source,
  });
  const client = await registry.get("cluster-1");
  const opts: { headers?: Record<string, unknown> } = {};
  await client.kc.applyToHTTPSOptions(opts);
  return opts.headers ?? {};
}

describe("createHostClusterClientRegistry", () => {
  it("carries extraHeaders on every request to the cluster", async () => {
    const headers = await headersFor({
      yaml: KUBECONFIG,
      fingerprint: "fp-1",
      extraHeaders: ACCESS_HEADERS,
    });

    expect(headers["CF-Access-Client-Id"]).toBe("abc.access");
    expect(headers["CF-Access-Client-Secret"]).toBe("s3cret");
    expect(headers.Authorization).toBe("Bearer sa-token");
  });

  it("sends no Access headers when the source omits them", async () => {
    const headers = await headersFor({ yaml: KUBECONFIG, fingerprint: "fp-1" });

    expect(headers["CF-Access-Client-Id"]).toBeUndefined();
    expect(headers.Authorization).toBe("Bearer sa-token");
  });

  // A rotated Access token must not keep serving the client holding the revoked
  // secret, so the fingerprint has to cover the headers, not just the yaml.
  it("rebuilds the client when the fingerprint changes", async () => {
    let source = {
      yaml: KUBECONFIG,
      fingerprint: "fp-1",
      extraHeaders: ACCESS_HEADERS,
    };
    const registry = createHostClusterClientRegistry({
      loadKubeconfigForCluster: async () => source,
    });

    const first = await registry.get("cluster-1");
    source = {
      yaml: KUBECONFIG,
      fingerprint: "fp-2",
      extraHeaders: { ...ACCESS_HEADERS, "CF-Access-Client-Secret": "rotated" },
    };
    registry.invalidate("cluster-1");
    const second = await registry.get("cluster-1");

    expect(second).not.toBe(first);
    const opts: { headers?: Record<string, unknown> } = {};
    await second.kc.applyToHTTPSOptions(opts);
    expect(opts.headers?.["CF-Access-Client-Secret"]).toBe("rotated");
  });

  it("reuses the cached client while the fingerprint is unchanged", async () => {
    const registry = createHostClusterClientRegistry({
      loadKubeconfigForCluster: async () => ({
        yaml: KUBECONFIG,
        fingerprint: "fp-1",
      }),
    });

    expect(await registry.get("cluster-1")).toBe(
      await registry.get("cluster-1"),
    );
  });
});
