process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5432/test";
process.env.BETTER_AUTH_URL ??= "http://localhost:3601";
process.env.BETTER_AUTH_SECRET ??= "0123456789abcdef0123456789abcdef";
process.env.STACKBERTH_CREDENTIALS_ENC_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcd";

import { beforeEach, describe, expect, mock, test } from "bun:test";

type MutableRow = Record<string, unknown>;

let serviceRow: MutableRow | null;
let clusterRow: MutableRow | null;
let updateImpl: (...args: unknown[]) => Promise<unknown>;
let createdHostname: MutableRow;
let activeCustomDomainCount: number;

const updateCalls: Array<Record<string, unknown>> = [];

// Avoid pulling service-deploy.service's heavy k8s/manifest graph into the
// unit test; only buildIngressHost is used here.
mock.module("./service-deploy.service", () => ({
  buildIngressHost: () => "app-x.example.com",
}));

mock.module("@aliturki/stackberth-common/config", () => ({
  config: {
    CF_TUNNEL_API_TOKEN: "tok",
    CF_ACCOUNT_API_TOKEN: undefined,
    TENANT_APP_ZONE_ID: "zone1",
    SERVICE_CUSTOM_DOMAIN_DCV_METHOD: "delegated",
    SERVICE_CUSTOM_DOMAIN_CNAME_TARGET: undefined,
    SERVICE_CUSTOM_DOMAIN_MAX_PER_TENANT: 10,
  },
}));

mock.module("@aliturki/stackberth-db", () => ({
  servicesRepository: {
    getById: async () => serviceRow,
    update: async (...args: unknown[]) => updateImpl(...args),
    countActiveCustomDomainsByTenant: async () => activeCustomDomainCount,
  },
  organizationsRepository: { getById: async () => ({ tenantId: "t1" }) },
  tenantsRepository: { getById: async () => ({ id: "t1", slug: "acme" }) },
  hostClustersRepository: { getActiveByTenant: async () => clusterRow },
}));

class FakeCloudflareHttpError extends Error {
  constructor(public readonly status: number) {
    super("cf");
  }
}

mock.module("@aliturki/stackberth-core/clients", () => ({
  cloudflare: {
    createCloudflareClient: () => ({}),
    createCustomHostname: async () => createdHostname,
    deleteCustomHostname: async () => {},
    getCustomHostname: async () => createdHostname,
    getDcvDelegationUuid: async () => undefined,
    CloudflareHttpError: FakeCloudflareHttpError,
  },
}));

const { serviceCustomDomainService } = await import(
  "./service-custom-domain.service"
);

beforeEach(() => {
  serviceRow = {
    id: "svc1",
    organizationId: "org1",
    slug: "web",
    customDomain: null,
    customDomainCfHostnameId: null,
    customDomainStatus: null,
  };
  clusterRow = { reachMode: "tunnel" };
  activeCustomDomainCount = 0;
  createdHostname = {
    id: "ch1",
    hostname: "app.customer.com",
    status: "pending",
    ssl: { status: "pending_validation" },
  };
  updateCalls.length = 0;
  updateImpl = async (_id, _org, patch) => {
    updateCalls.push(patch as Record<string, unknown>);
    return { ...(serviceRow as MutableRow), ...(patch as MutableRow) };
  };
});

describe("attach guards", () => {
  test("rejects when the app cluster is not on tunnel reach", async () => {
    clusterRow = { reachMode: "public-ip" };
    await expect(
      serviceCustomDomainService.attach("org1", "svc1", "app.customer.com"),
    ).rejects.toMatchObject({ code: "service.custom_domain.reach_required" });
    expect(updateCalls).toHaveLength(0);
  });

  test("rejects when no active cluster exists", async () => {
    clusterRow = null;
    await expect(
      serviceCustomDomainService.attach("org1", "svc1", "app.customer.com"),
    ).rejects.toMatchObject({ code: "service.custom_domain.reach_required" });
  });

  test("rejects an invalid hostname before touching the cluster", async () => {
    await expect(
      serviceCustomDomainService.attach("org1", "svc1", "not a domain"),
    ).rejects.toMatchObject({ code: "service.custom_domain.invalid" });
  });

  test("surfaces a duplicate domain as a friendly conflict", async () => {
    updateImpl = async () => {
      throw {
        code: "23505",
        constraint_name: "service_custom_domain_uidx",
      };
    };
    await expect(
      serviceCustomDomainService.attach("org1", "svc1", "app.customer.com"),
    ).rejects.toMatchObject({ code: "service.custom_domain.taken" });
  });

  test("reserves then persists the CF hostname id on success", async () => {
    const row = await serviceCustomDomainService.attach(
      "org1",
      "svc1",
      "app.customer.com",
    );
    // First update reserves the claim; second persists the hostname id.
    expect(updateCalls[0]).toMatchObject({
      customDomain: "app.customer.com",
      customDomainStatus: "pending_dns",
      customDomainCfHostnameId: null,
    });
    expect(updateCalls[1]).toMatchObject({ customDomainCfHostnameId: "ch1" });
    expect(row).toMatchObject({ customDomainCfHostnameId: "ch1" });
  });
});

describe("per-tenant quota", () => {
  test("rejects a net-new claim at or over the cap before any provision", async () => {
    activeCustomDomainCount = 10;
    await expect(
      serviceCustomDomainService.attach("org1", "svc1", "app.customer.com"),
    ).rejects.toMatchObject({ code: "service.custom_domain.quota_exceeded" });
    // Rejected before reserving the claim or calling the edge provider.
    expect(updateCalls).toHaveLength(0);
  });

  test("allows a net-new claim under the cap", async () => {
    activeCustomDomainCount = 3;
    const row = await serviceCustomDomainService.attach(
      "org1",
      "svc1",
      "app.customer.com",
    );
    expect(row).toMatchObject({ customDomainCfHostnameId: "ch1" });
  });

  test("re-pointing an existing domain skips the cap even when full", async () => {
    activeCustomDomainCount = 10;
    (serviceRow as MutableRow).customDomain = "old.customer.com";
    (serviceRow as MutableRow).customDomainCfHostnameId = "ch-old";
    const row = await serviceCustomDomainService.attach(
      "org1",
      "svc1",
      "app.customer.com",
    );
    expect(row).toMatchObject({ customDomainCfHostnameId: "ch1" });
  });
});
