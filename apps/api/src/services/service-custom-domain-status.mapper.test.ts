import { describe, expect, test } from "bun:test";
import { SERVICE_CUSTOM_DOMAIN_STATUS } from "@aliturki/stackberth-common/constants";
import { mapCfToCustomDomainStatus } from "./service-custom-domain-status.mapper";

describe("mapCfToCustomDomainStatus", () => {
  test("active only when hostname active AND ssl active", () => {
    expect(mapCfToCustomDomainStatus("active", "active")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE,
    );
  });

  test("hostname active but ssl still issuing is verifying, not active", () => {
    expect(mapCfToCustomDomainStatus("active", "pending_issuance")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING,
    );
  });

  test("fresh registration with no ssl status is pending_dns", () => {
    expect(mapCfToCustomDomainStatus("pending", undefined)).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS,
    );
  });

  test("ssl pending_validation (waiting on customer DNS) is pending_dns", () => {
    expect(mapCfToCustomDomainStatus("pending", "pending_validation")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS,
    );
  });

  test("ssl issuing/deploying is verifying", () => {
    expect(mapCfToCustomDomainStatus("pending", "pending_issuance")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING,
    );
    expect(mapCfToCustomDomainStatus("pending", "pending_deployment")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING,
    );
    expect(mapCfToCustomDomainStatus("pending", "initializing")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING,
    );
  });

  test("blocked or moved hostname is error regardless of ssl", () => {
    expect(mapCfToCustomDomainStatus("blocked", "active")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
    expect(
      mapCfToCustomDomainStatus("pending_blocked", "pending_validation"),
    ).toBe(SERVICE_CUSTOM_DOMAIN_STATUS.ERROR);
    expect(mapCfToCustomDomainStatus("moved", undefined)).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
  });

  test("ssl validation/issuance timeout is error", () => {
    expect(mapCfToCustomDomainStatus("pending", "validation_timed_out")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
    expect(mapCfToCustomDomainStatus("pending", "issuance_timed_out")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
  });

  test("expired or inactive cert is error", () => {
    expect(mapCfToCustomDomainStatus("active", "expired")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
    expect(mapCfToCustomDomainStatus("active", "inactive")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
  });

  test("hostname error dominates an active cert", () => {
    expect(mapCfToCustomDomainStatus("deleted", "active")).toBe(
      SERVICE_CUSTOM_DOMAIN_STATUS.ERROR,
    );
  });
});
