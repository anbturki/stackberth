import { describe, expect, test } from "bun:test";
import { PLATFORM_ROOT_DOMAIN } from "../constants";
import { updateServiceInputSchema } from "./service";
import { tenantCustomDomainSchema } from "./tenant";

describe("service customDomain validation", () => {
  test("accepts a valid subdomain hostname", () => {
    const result = tenantCustomDomainSchema.safeParse("app.customer.com");
    expect(result.success).toBe(true);
  });

  test("a service update cannot set the domain and skip verification", () => {
    const result = updateServiceInputSchema.safeParse({
      displayName: "App",
      customDomain: "app.customer.com",
    });
    expect(result.data).not.toHaveProperty("customDomain");
  });

  test("rejects the platform root domain", () => {
    const result = tenantCustomDomainSchema.safeParse(PLATFORM_ROOT_DOMAIN);
    expect(result.success).toBe(false);
  });

  test("rejects a host on the platform root", () => {
    const result = tenantCustomDomainSchema.safeParse(
      `app.${PLATFORM_ROOT_DOMAIN}`,
    );
    expect(result.success).toBe(false);
  });

  test("rejects malformed input (no dot, spaces, uppercase)", () => {
    for (const bad of ["notadomain", "has spaces.com", "App.Customer.Com"]) {
      expect(tenantCustomDomainSchema.safeParse(bad).success).toBe(false);
    }
  });
});
