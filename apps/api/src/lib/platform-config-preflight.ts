import { config } from "@aliturki/stackberth-common/config";
import type { PreflightCheckStatus } from "@aliturki/stackberth-common/schemas";

// Platform-level config that reconcilers depend on but that degrades SILENTLY
// when unset - for example a missing TENANT_APP_ZONE_ID disables tenant app DNS
// with nothing surfacing it. Checked at boot (a
// logged readiness summary) and by the cluster doctor. Non-fatal by design:
// loadConfig() already fail-closes on the truly-required secrets; these knobs
// disable a feature rather than the process, so we WARN loudly instead of
// crashing a console that still serves every other surface.

// Narrower than the doctor's CheckStatus on purpose: reading config at boot is
// instantaneous, so there is no "progressing" verdict to report. Widens cleanly
// where the doctor folds these in alongside live checks.
export type PreflightCheck = {
  name: string;
  status: PreflightCheckStatus;
  detail: string;
  // Capability-phrased; never names the underlying env var / secret store in a
  // value that could reach the UI (that stays in server logs only).
  remediation?: string;
};

export function platformConfigChecks(): PreflightCheck[] {
  return [appDnsCheck(), registryStorageCheck(), acmeEmailCheck()];
}

// Mirrors host-cluster-app-dns.service readEnv(): both must be set or the
// tenant app-hostname wildcard reconcile is off.
function appDnsCheck(): PreflightCheck {
  const missing = missingKeys({
    CLOUDFLARE_API_TOKEN: config.CLOUDFLARE_API_TOKEN,
    TENANT_APP_ZONE_ID: config.TENANT_APP_ZONE_ID,
  });
  if (missing.length === 0) {
    return {
      name: "app-DNS reconcile",
      status: "ok",
      detail: "tenant app hostnames are provisioned automatically",
    };
  }
  logMissing("app-DNS reconcile disabled", missing);
  return {
    name: "app-DNS reconcile",
    status: "fail",
    detail:
      "disabled - platform app-zone DNS credentials are not configured; " +
      "tenant app hostnames will not be created automatically",
    remediation:
      "Configure the platform app-DNS zone credentials and roll the console.",
  };
}

// The zot registry addon pushes layers to object storage; all four connection
// fields must be present (region has a default, so it is not required).
function registryStorageCheck(): PreflightCheck {
  const missing = missingKeys({
    REGISTRY_STORAGE_ENDPOINT: config.REGISTRY_STORAGE_ENDPOINT,
    REGISTRY_STORAGE_BUCKET: config.REGISTRY_STORAGE_BUCKET,
    REGISTRY_STORAGE_ACCESS_KEY_ID: config.REGISTRY_STORAGE_ACCESS_KEY_ID,
    REGISTRY_STORAGE_SECRET_ACCESS_KEY:
      config.REGISTRY_STORAGE_SECRET_ACCESS_KEY,
  });
  if (missing.length === 0) {
    return {
      name: "registry object storage",
      status: "ok",
      detail: "configured",
    };
  }
  logMissing("registry object storage incomplete", missing);
  return {
    name: "registry object storage",
    status: "warn",
    detail:
      "not fully configured - managed registry installs will fail to persist layers",
    remediation:
      "Configure the platform registry object-storage connection and roll the console.",
  };
}

// Has a schema default, so it is effectively always set; the check documents
// the dependency and would catch a future switch to a required, unset value.
function acmeEmailCheck(): PreflightCheck {
  if (config.PLATFORM_ACME_EMAIL) {
    return {
      name: "ACME account email",
      status: "ok",
      detail: "set for Let's Encrypt registration",
    };
  }
  return {
    name: "ACME account email",
    status: "warn",
    detail: "unset - cert-manager cannot register a Let's Encrypt account",
    remediation:
      "Configure the platform ACME account email and roll the console.",
  };
}

function missingKeys(entries: Record<string, unknown>): string[] {
  return Object.entries(entries)
    .filter(([, value]) => !value)
    .map(([key]) => key);
}

function logMissing(headline: string, missing: string[]): void {
  console.error(
    `[config-preflight] ${headline}: missing ${missing.join(", ")}`,
  );
}
