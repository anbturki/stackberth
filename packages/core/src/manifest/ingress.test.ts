import { describe, expect, test } from "bun:test";
import { synthesizeIngress } from "./ingress";
import type { ServiceManifestInput } from "./types";

const PRIMARY_HOST = "web-abc12.acme.example.com";
const CUSTOM_HOST = "app.customer.com";

function baseInput(
  overrides: Partial<ServiceManifestInput> = {},
): ServiceManifestInput {
  return {
    serviceId: "svc_abc",
    serviceSlug: "web-abc12",
    organizationId: "org_1",
    organizationSlug: "acme",
    namespace: "ns-prod",
    networkScope: "public",
    imageRef: "registry.example/web:tag",
    port: 3000,
    ingress: {
      enabled: true,
      host: PRIMARY_HOST,
      ingressClassName: "traefik",
      wildcardCovered: true,
    },
    ...overrides,
  };
}

describe("synthesizeIngress custom domain", () => {
  test("emits only the primary host when no custom host is set", () => {
    const ingress = synthesizeIngress(baseInput());
    expect(ingress).not.toBeNull();
    expect(ingress?.spec?.rules).toHaveLength(1);
    expect(ingress?.spec?.rules?.[0]?.host).toBe(PRIMARY_HOST);
    expect(ingress?.spec?.tls).toHaveLength(1);
    expect(ingress?.spec?.tls?.[0]?.hosts).toEqual([PRIMARY_HOST]);
  });

  test("emits a second exact-host rule + TLS entry when a custom host is set", () => {
    const ingress = synthesizeIngress(
      baseInput({
        ingress: { ...baseInput().ingress, customHost: CUSTOM_HOST },
      }),
    );
    expect(ingress?.spec?.rules).toHaveLength(2);
    expect(ingress?.spec?.rules?.[0]?.host).toBe(PRIMARY_HOST);
    expect(ingress?.spec?.rules?.[1]?.host).toBe(CUSTOM_HOST);

    const customRule = ingress?.spec?.rules?.[1];
    const primaryRule = ingress?.spec?.rules?.[0];
    expect(customRule?.http?.paths).toHaveLength(1);
    expect(customRule?.http?.paths?.[0]?.path).toBe("/");
    expect(customRule?.http?.paths?.[0]?.pathType).toBe("Prefix");
    // Exact-host binds to the same service backend as the primary host.
    expect(customRule?.http?.paths?.[0]?.backend).toEqual(
      primaryRule?.http?.paths?.[0]?.backend,
    );

    expect(ingress?.spec?.tls).toHaveLength(2);
    expect(ingress?.spec?.tls?.[1]?.hosts).toEqual([CUSTOM_HOST]);
    // Wildcard-style TLS: no cert-manager secret for the custom host.
    expect(ingress?.spec?.tls?.[1]?.secretName).toBeUndefined();
    expect(
      ingress?.metadata?.annotations?.[
        "traefik.ingress.kubernetes.io/router.tls"
      ],
    ).toBe("true");
  });

  test("leaves the primary host untouched when a custom host is added", () => {
    const withCustom = synthesizeIngress(
      baseInput({
        ingress: { ...baseInput().ingress, customHost: CUSTOM_HOST },
      }),
    );
    const withoutCustom = synthesizeIngress(baseInput());
    expect(withCustom?.spec?.rules?.[0]).toEqual(
      withoutCustom?.spec?.rules?.[0],
    );
    expect(withCustom?.spec?.tls?.[0]).toEqual(withoutCustom?.spec?.tls?.[0]);
  });

  test("custom host rides the wildcard-style TLS on a non-wildcard primary too", () => {
    const ingress = synthesizeIngress(
      baseInput({
        ingress: {
          ...baseInput().ingress,
          wildcardCovered: false,
          customHost: CUSTOM_HOST,
        },
      }),
    );
    expect(ingress?.spec?.tls?.[0]?.secretName).toBe("web-abc12-tls");
    expect(ingress?.spec?.tls?.[1]?.secretName).toBeUndefined();
    expect(
      ingress?.metadata?.annotations?.[
        "traefik.ingress.kubernetes.io/router.tls"
      ],
    ).toBe("true");
  });
});
