import { pickConfig } from "@aliturki/stackberth-common/config";
import {
  SERVICE_CUSTOM_DOMAIN_DCV_METHODS,
  type ServiceCustomDomainDcvMethod,
} from "@aliturki/stackberth-common/constants";
import type { CloudflareClient } from "./client";

const config = pickConfig(["SERVICE_CUSTOM_DOMAIN_DCV_METHOD"]);

// Hostname activation status per the Cloudflare custom_hostnames API. Distinct
// from ssl.status (which carries pending_issuance/deployment/validation, ...).
// https://developers.cloudflare.com/api/resources/custom_hostnames/methods/get/
export type CustomHostnameStatus =
  | "active"
  | "pending"
  | "active_redeploying"
  | "moved"
  | "pending_deletion"
  | "deleted"
  | "pending_blocked"
  | "pending_migration"
  | "pending_provisioned"
  | "test_pending"
  | "test_active"
  | "test_active_apex"
  | "test_blocked"
  | "test_failed"
  | "provisioned"
  | "blocked";

// ssl.status per the same API. The status mapper (CD-4) collapses this + the
// hostname status into the product-facing SERVICE_CUSTOM_DOMAIN_STATUS.
// https://developers.cloudflare.com/api/resources/custom_hostnames/methods/get/
export type CustomHostnameSslStatus =
  | "initializing"
  | "pending_validation"
  | "deleted"
  | "pending_issuance"
  | "pending_deployment"
  | "pending_deletion"
  | "pending_expiration"
  | "expired"
  | "active"
  | "initializing_timed_out"
  | "validation_timed_out"
  | "issuance_timed_out"
  | "deployment_timed_out"
  | "deletion_timed_out"
  | "pending_cleanup"
  | "staging_deployment"
  | "staging_active"
  | "deactivating"
  | "inactive"
  | "backup_issued"
  | "holding_deployment";

// One DCV record the customer must add (the DNS-record UX reads these). Any of
// cname/txt/http/email is populated depending on ssl.method.
export type CustomHostnameSslValidationRecord = {
  cname?: string;
  cname_target?: string;
  txt_name?: string;
  txt_value?: string;
  http_body?: string;
  http_url?: string;
  emails?: string[];
  status?: string;
};

export type CustomHostname = {
  id: string;
  hostname: string;
  status: CustomHostnameStatus;
  custom_origin_server?: string;
  custom_metadata?: Record<string, string>;
  verification_errors?: string[];
  ownership_verification?: { name: string; type: string; value: string };
  ownership_verification_http?: { http_body: string; http_url: string };
  ssl?: {
    status?: CustomHostnameSslStatus;
    validation_records?: CustomHostnameSslValidationRecord[];
    validation_errors?: { message: string }[];
  };
};

// Cloudflare's ssl.method (DCV transport). Closed set per the create API.
// https://developers.cloudflare.com/api/resources/custom_hostnames/methods/create/
export const CF_HOSTNAME_SSL_METHODS = ["http", "txt", "email"] as const;
export type CfHostnameSslMethod = (typeof CF_HOSTNAME_SSL_METHODS)[number];
export const CF_HOSTNAME_SSL_METHOD = Object.fromEntries(
  CF_HOSTNAME_SSL_METHODS.map((m) => [m, m]),
) as { readonly [M in CfHostnameSslMethod]: M };

// Our DCV method -> Cloudflare's ssl.method. Delegated DCV and plain per-cert
// TXT both validate over a TXT record, so both ride ssl.method "txt"; they
// differ only in the DNS records the customer adds (the delegation CNAME is a
// one-time extra), which is a service-layer/UX concern, not a create-call one.
export function dcvMethodToCfSslMethod(
  method: ServiceCustomDomainDcvMethod,
): CfHostnameSslMethod {
  switch (method) {
    case SERVICE_CUSTOM_DOMAIN_DCV_METHODS.DELEGATED:
    case SERVICE_CUSTOM_DOMAIN_DCV_METHODS.TXT:
      return CF_HOSTNAME_SSL_METHOD.txt;
  }
}

export type CreateCustomHostnameOptions = {
  // Defaults to the config DCV method mapped to a CF ssl.method.
  sslMethod?: CfHostnameSslMethod;
  customOriginServer?: string;
  customMetadata?: Record<string, string>;
};

// dv = domain validation. ubiquitous bundle = widest client trust store.
type CreateBody = {
  hostname: string;
  ssl: {
    method: CfHostnameSslMethod;
    type: "dv";
    bundle_method: "ubiquitous";
  };
  custom_origin_server?: string;
  custom_metadata?: Record<string, string>;
};

function basePath(zoneId: string): string {
  return `/zones/${zoneId}/custom_hostnames`;
}

export async function createCustomHostname(
  client: CloudflareClient,
  zoneId: string,
  hostname: string,
  options: CreateCustomHostnameOptions = {},
): Promise<CustomHostname> {
  const sslMethod =
    options.sslMethod ??
    dcvMethodToCfSslMethod(config.SERVICE_CUSTOM_DOMAIN_DCV_METHOD);
  const body: CreateBody = {
    hostname,
    ssl: { method: sslMethod, type: "dv", bundle_method: "ubiquitous" },
  };
  if (options.customOriginServer !== undefined) {
    body.custom_origin_server = options.customOriginServer;
  }
  if (options.customMetadata !== undefined) {
    body.custom_metadata = options.customMetadata;
  }
  return client.request<CustomHostname>(basePath(zoneId), {
    method: "POST",
    body,
  });
}

export async function listCustomHostnamesByName(
  client: CloudflareClient,
  zoneId: string,
  hostname: string,
): Promise<CustomHostname[]> {
  return client.request<CustomHostname[]>(
    `${basePath(zoneId)}?hostname=${encodeURIComponent(hostname)}`,
  );
}

export async function getCustomHostname(
  client: CloudflareClient,
  zoneId: string,
  id: string,
): Promise<CustomHostname> {
  return client.request<CustomHostname>(`${basePath(zoneId)}/${id}`);
}

export async function deleteCustomHostname(
  client: CloudflareClient,
  zoneId: string,
  id: string,
): Promise<void> {
  await client.request<{ id: string }>(`${basePath(zoneId)}/${id}`, {
    method: "DELETE",
  });
}
