process.env.TENANT_APP_ZONE ??= "apps.example.com";
process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5432/test";
process.env.BETTER_AUTH_URL ??= "http://localhost:3601";
process.env.BETTER_AUTH_SECRET ??= "0123456789abcdef0123456789abcdef";
process.env.STACKBERTH_CREDENTIALS_ENC_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcd";

import { describe, expect, it } from "bun:test";
import { APISERVER_REACH_MODE } from "@aliturki/stackberth-common/constants";
import { apiserverTunnelHost } from "./apiserver-host";
import { buildTunnelIngressConfig } from "./tunnel-ingress";

const CLUSTER_ID = "cl0000000000000000000000";

describe("buildTunnelIngressConfig", () => {
  it("serves only the app catch-all under tailscale-proxy", () => {
    const { ingress } = buildTunnelIngressConfig({
      id: CLUSTER_ID,
      apiserverReachMode: APISERVER_REACH_MODE["tailscale-proxy"],
    });

    expect(ingress).toHaveLength(1);
    expect(ingress[0]?.hostname).toBeUndefined();
  });

  it("prepends the apiserver rule under cf-tunnel-access", () => {
    const { ingress } = buildTunnelIngressConfig({
      id: CLUSTER_ID,
      apiserverReachMode: APISERVER_REACH_MODE["cf-tunnel-access"],
    });

    expect(ingress).toHaveLength(2);
    expect(ingress[0]?.hostname).toBe(apiserverTunnelHost({ id: CLUSTER_ID }));
    expect(ingress[0]?.service).toBe("https://kubernetes.default.svc:443");
  });

  // cloudflared rejects a config whose final rule is hostname-scoped.
  it("keeps the catch-all last in every mode", () => {
    for (const mode of Object.values(APISERVER_REACH_MODE)) {
      const { ingress } = buildTunnelIngressConfig({
        id: CLUSTER_ID,
        apiserverReachMode: mode,
      });

      expect(ingress.at(-1)?.hostname).toBeUndefined();
    }
  });
});

describe("apiserverTunnelHost", () => {
  it("stays one label deep so Universal SSL covers it", () => {
    const host = apiserverTunnelHost({ id: CLUSTER_ID });

    expect(host.split(".")).toHaveLength(3);
    expect(host).toContain(CLUSTER_ID);
  });

  it("is unique per cluster id", () => {
    expect(apiserverTunnelHost({ id: "aaa" })).not.toBe(
      apiserverTunnelHost({ id: "bbb" }),
    );
  });
});
