import { describe, expect, test } from "bun:test";
import { synthesizeDeployment } from "./deployment";
import { synthesizeHpa } from "./hpa";
import {
  interceptorExternalNameSvcName,
  KEDA_INTERCEPTOR_PROXY_FQDN,
  KEDA_INTERCEPTOR_PROXY_PORT,
  synthesizeHttpScaledObject,
  synthesizeInterceptorExternalName,
} from "./http-scaled-object";
import { synthesizeIngress } from "./ingress";
import type { ServiceManifestInput } from "./types";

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
      host: "web-abc12.acme.example.com",
      ingressClassName: "traefik",
      wildcardCovered: true,
    },
    ...overrides,
  };
}

describe("scale-to-zero synthesis", () => {
  test("emits no KEDA objects when scaleToZero is unset", () => {
    const input = baseInput();
    expect(synthesizeHttpScaledObject(input)).toBeNull();
    expect(synthesizeInterceptorExternalName(input)).toBeNull();
  });

  test("emits no KEDA objects for a scaleToZero service without an ingress", () => {
    const input = baseInput({
      scaleToZero: true,
      networkScope: "project",
      ingress: { ...baseInput().ingress, enabled: false },
    });
    expect(synthesizeHttpScaledObject(input)).toBeNull();
    expect(synthesizeInterceptorExternalName(input)).toBeNull();
  });

  test("HTTPScaledObject targets the app deployment + service, host-routed, min 0", () => {
    const input = baseInput({ scaleToZero: true });
    const hso = synthesizeHttpScaledObject(input);
    expect(hso).not.toBeNull();
    if (!hso) return;
    expect(hso.apiVersion).toBe("http.keda.sh/v1alpha1");
    expect(hso.kind).toBe("HTTPScaledObject");
    expect(hso.metadata.name).toBe("web-abc12");
    expect(hso.metadata.namespace).toBe("ns-prod");
    expect(hso.spec.hosts).toEqual(["web-abc12.acme.example.com"]);
    expect(hso.spec.scaleTargetRef.name).toBe("web-abc12");
    expect(hso.spec.scaleTargetRef.kind).toBe("Deployment");
    expect(hso.spec.scaleTargetRef.service).toBe("web-abc12");
    expect(hso.spec.scaleTargetRef.port).toBe(80);
    expect(hso.spec.replicas.min).toBe(0);
    expect(hso.spec.replicas.max).toBeGreaterThan(0);
  });

  test("ExternalName bridge points at the interceptor proxy FQDN + port", () => {
    const input = baseInput({ scaleToZero: true });
    const svc = synthesizeInterceptorExternalName(input);
    expect(svc).not.toBeNull();
    if (!svc) return;
    expect(svc.metadata?.name).toBe(
      interceptorExternalNameSvcName("web-abc12"),
    );
    expect(svc.spec?.type).toBe("ExternalName");
    expect(svc.spec?.externalName).toBe(KEDA_INTERCEPTOR_PROXY_FQDN);
    expect(svc.spec?.ports?.[0]?.port).toBe(KEDA_INTERCEPTOR_PROXY_PORT);
  });

  test("ingress backend routes to the interceptor bridge under scale-to-zero", () => {
    const on = synthesizeIngress(baseInput({ scaleToZero: true }));
    const backend = on?.spec?.rules?.[0]?.http?.paths?.[0]?.backend;
    expect(backend?.service?.name).toBe(
      interceptorExternalNameSvcName("web-abc12"),
    );
    expect(backend?.service?.port?.number).toBe(KEDA_INTERCEPTOR_PROXY_PORT);
  });

  test("ingress backend routes to the app service without scale-to-zero", () => {
    const off = synthesizeIngress(baseInput());
    const backend = off?.spec?.rules?.[0]?.http?.paths?.[0]?.backend;
    expect(backend?.service?.name).toBe("web-abc12");
    expect(backend?.service?.port?.number).toBe(80);
  });

  test("CPU HPA is suppressed under scale-to-zero (KEDA owns replicas)", () => {
    const withAutoscaling = {
      minReplicas: 1,
      maxReplicas: 4,
      targetCpuPercent: 70,
    };
    expect(
      synthesizeHpa(baseInput({ autoscaling: withAutoscaling })),
    ).not.toBeNull();
    expect(
      synthesizeHpa(
        baseInput({ scaleToZero: true, autoscaling: withAutoscaling }),
      ),
    ).toBeNull();
  });

  test("deployment omits static replicas under scale-to-zero", () => {
    const off = synthesizeDeployment(baseInput({ replicas: 3 }));
    expect(off.spec?.replicas).toBe(3);
    const on = synthesizeDeployment(
      baseInput({ scaleToZero: true, replicas: 3 }),
    );
    expect(on.spec?.replicas).toBeUndefined();
  });
});
