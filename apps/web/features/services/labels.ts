import {
  SERVICE_CUSTOM_DOMAIN_STATUS,
  type ServiceCustomDomainStatus,
} from "@aliturki/stackberth-common/constants";
import {
  DEPLOY_STATUS,
  NETWORK_SCOPES,
  type NetworkScope,
  type ServiceDeployStatus,
} from "@aliturki/stackberth-common/schemas";
import type { StatusTone } from "@/components/common/status-tone";

export const NETWORK_SCOPE_OPTIONS: Array<{
  value: NetworkScope;
  label: string;
  hint: string;
}> = [
  {
    value: NETWORK_SCOPES.PUBLIC,
    label: "Public",
    hint: "Reachable from the internet",
  },
  {
    value: NETWORK_SCOPES.PROJECT,
    label: "Project",
    hint: "Only this project",
  },
  {
    value: NETWORK_SCOPES.WORKSPACE,
    label: "Workspace",
    hint: "Anything in your workspace",
  },
];

export const NETWORK_SCOPE_LABEL: Record<NetworkScope, string> = {
  [NETWORK_SCOPES.PUBLIC]: "Public",
  [NETWORK_SCOPES.PROJECT]: "Project",
  [NETWORK_SCOPES.WORKSPACE]: "Workspace",
};

// Label lookup for a serializer-typed (plain string) scope. The value is
// DB-CHECK-constrained to a NetworkScope, so a miss only happens on drift;
// fall back to the raw value rather than crash the render.
export function networkScopeLabel(scope: string): string {
  return NETWORK_SCOPE_LABEL[scope as NetworkScope] ?? scope;
}

// Product-neutral deployment status copy. Raw enum values (syncing/superseded/
// degraded) are internal reconcile terms and must never reach a tenant surface.
export const DEPLOY_STATUS_LABEL: Record<ServiceDeployStatus, string> = {
  [DEPLOY_STATUS.PENDING]: "Queued",
  [DEPLOY_STATUS.SYNCING]: "Deploying",
  [DEPLOY_STATUS.HEALTHY]: "Live",
  [DEPLOY_STATUS.DEGRADED]: "Unhealthy",
  [DEPLOY_STATUS.FAILED]: "Failed",
  [DEPLOY_STATUS.IDLE]: "Sleeping",
  [DEPLOY_STATUS.SUPERSEDED]: "Replaced",
};

// Deploy status is serializer-typed (plain string); fall back to the raw value
// rather than crash the render if a new status lands before this map does.
export function deployStatusLabel(status: string): string {
  return DEPLOY_STATUS_LABEL[status as ServiceDeployStatus] ?? status;
}

// Product-neutral custom-domain lifecycle copy. Keyed on the shared const so a
// new status can't drift the label + tone out of sync. No provider/cert/DNS
// jargon reaches this tenant surface.
type CustomDomainStatusMeta = { label: string; tone: StatusTone };

export const CUSTOM_DOMAIN_STATUS_META: Record<
  ServiceCustomDomainStatus,
  CustomDomainStatusMeta
> = {
  [SERVICE_CUSTOM_DOMAIN_STATUS.PENDING_DNS]: {
    label: "Add DNS records",
    tone: "warn",
  },
  [SERVICE_CUSTOM_DOMAIN_STATUS.VERIFYING]: {
    label: "Verifying",
    tone: "info",
  },
  [SERVICE_CUSTOM_DOMAIN_STATUS.ACTIVE]: { label: "Active", tone: "ok" },
  [SERVICE_CUSTOM_DOMAIN_STATUS.ERROR]: {
    label: "Needs attention",
    tone: "err",
  },
};
