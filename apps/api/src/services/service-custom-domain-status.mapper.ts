import {
  SERVICE_CUSTOM_DOMAIN_STATUS,
  type ServiceCustomDomainStatus,
} from "@aliturki/stackberth-common/constants";
import type { cloudflare } from "@aliturki/stackberth-core/clients";

type CfHostnameStatus = cloudflare.CustomHostnameStatus;
type CfSslStatus = cloudflare.CustomHostnameSslStatus;

const HOSTNAME_PHASES = ["active", "pending", "error"] as const;
type HostnamePhase = (typeof HOSTNAME_PHASES)[number];

const SSL_PHASES = ["active", "pending_dns", "verifying", "error"] as const;
type SslPhase = (typeof SSL_PHASES)[number];

// CF hostname activation status collapsed to our decision phase. `deleted`/
// `moved`/`blocked` are terminal failures; `test_*` are staging-zone states.
const HOSTNAME_STATUS_PHASE: Record<CfHostnameStatus, HostnamePhase> = {
  active: "active",
  test_active: "active",
  test_active_apex: "active",
  pending: "pending",
  active_redeploying: "pending",
  pending_deletion: "pending",
  pending_migration: "pending",
  pending_provisioned: "pending",
  provisioned: "pending",
  test_pending: "pending",
  moved: "error",
  deleted: "error",
  pending_blocked: "error",
  blocked: "error",
  test_blocked: "error",
  test_failed: "error",
};

// CF ssl.status collapsed to our decision phase. `pending_validation` means CF
// is still waiting on the customer's DNS (product `pending_dns`); the other
// `pending_*`/`staging_*` states mean CF is actively issuing/deploying
// (`verifying`); every `*_timed_out`/`expired`/`inactive` is terminal.
const SSL_STATUS_PHASE: Record<CfSslStatus, SslPhase> = {
  active: "active",
  pending_validation: "pending_dns",
  initializing: "verifying",
  pending_issuance: "verifying",
  pending_deployment: "verifying",
  pending_cleanup: "verifying",
  pending_expiration: "verifying",
  staging_deployment: "verifying",
  staging_active: "verifying",
  backup_issued: "verifying",
  holding_deployment: "verifying",
  pending_deletion: "error",
  deleted: "error",
  deactivating: "error",
  inactive: "error",
  expired: "error",
  initializing_timed_out: "error",
  validation_timed_out: "error",
  issuance_timed_out: "error",
  deployment_timed_out: "error",
  deletion_timed_out: "error",
};

// Collapse Cloudflare's hostname status + ssl.status into the product-facing
// lifecycle. ACTIVE requires both the hostname and the cert to be active; any
// terminal failure on either side is ERROR; a missing ssl.status (fresh
// registration, cert not started) reads as PENDING_DNS.
export function mapCfToCustomDomainStatus(
  hostnameStatus: CfHostnameStatus,
  sslStatus: CfSslStatus | undefined,
): ServiceCustomDomainStatus {
  const hostnamePhase = HOSTNAME_STATUS_PHASE[hostnameStatus];
  if (hostnamePhase === "error") return SERVICE_CUSTOM_DOMAIN_STATUS.ERROR;

  const sslPhase: SslPhase = sslStatus
    ? SSL_STATUS_PHASE[sslStatus]
    : "pending_dns";
  if (sslPhase === "error") return SERVICE_CUSTOM_DOMAIN_STATUS.ERROR;
  if (hostnamePhase === "active" && sslPhase === "active") {
    return SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE;
  }
  if (sslPhase === "pending_dns")
    return SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS;
  return SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING;
}
