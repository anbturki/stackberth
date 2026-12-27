// Shared constants. Add narrow named exports here; avoid catch-all defaults.

export const COOKIE_PREFIX = "stackberth";

// Better Auth role values. `admin` unlocks the cross-org admin surface (api
// gates /api/admin/*, web gates /(admin) layout); `user` is the default role
// (matches the admin plugin's defaultRole). The admin Users page toggles
// between the two.
export const PLATFORM_ADMIN_ROLE = "admin";
export const PLATFORM_USER_ROLE = "user";
export const PLATFORM_ROLES = [
  PLATFORM_ADMIN_ROLE,
  PLATFORM_USER_ROLE,
] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

// MCP OAuth 2.1 capability scopes advertised by the Better Auth `mcp` plugin
// (the authorization server fronting the /mcp resource server). Three tiers:
//   read  - list/get/logs, org-scoped visibility
//   write - mutations + managed-service credential reads
//   admin - cross-tenant platform operations; ALSO requires PLATFORM_ADMIN_ROLE
//           (scope alone never grants admin: the resource server double-gates)
// Single source for the plugin's advertised scopes and the resource-server gate.
// The plugin always prepends the OIDC base scopes (openid/profile/email/
// offline_access), so only these three are handed to it.
export const MCP_CONSENT_PATH = "/oauth/consent";
export const GITHUB_CONNECT_PATH = "/connect/github";
export const GITHUB_CONNECT_PROBLEM = {
  expired: "expired",
  notAdmin: "not-admin",
} as const;
export type GithubConnectProblem =
  (typeof GITHUB_CONNECT_PROBLEM)[keyof typeof GITHUB_CONNECT_PROBLEM];

export const MCP_SCOPES = {
  read: "stackberth:read",
  write: "stackberth:write",
  admin: "stackberth:admin",
} as const;
export type McpScope = (typeof MCP_SCOPES)[keyof typeof MCP_SCOPES];
export const MCP_SCOPE_VALUES = [
  MCP_SCOPES.read,
  MCP_SCOPES.write,
  MCP_SCOPES.admin,
] as const;
// Identity and refresh scopes offered next to the capability scopes.
export const OAUTH_BASE_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
] as const;
export const OAUTH_ADVERTISED_SCOPES = [
  ...OAUTH_BASE_SCOPES,
  ...MCP_SCOPE_VALUES,
] as const;

// Email-OTP policy. Single source for the Better Auth emailOTP plugin and the
// OTP email template so the "expires in N minutes" copy can't drift from the
// real lifetime. Tuned to OWASP ASVS V2.7: <=10min expiry (2.7.2), 8 digits
// (~26.6 bits, clears the 20-bit floor in 2.7.6), <=100 fails/hr via 3 attempts
// (2.2.1). Storage is hashed and single-use at the plugin level (2.7.5, 2.7.3).
export const OTP_LENGTH = 8;
export const OTP_EXPIRES_IN_SECONDS = 300;
export const OTP_ALLOWED_ATTEMPTS = 3;

// The platform's own (built-in) tenant. Inserted by a migration at this
// fixed cuid2 so app code identifies it by id without a DB lookup - the slug
// is display-derived and may drift, the id never does. Every existing user +
// org pre-dating the tenant model lives under this id.
export const PLATFORM_TENANT_ID = "eomh3if90ht16s1sn8tzcse0";
export const PLATFORM_BRAND_NAME = "Stackberth";
// Canonical slug/displayName for the platform tenant. The seed script aligns
// the live row to these.
export const PLATFORM_TENANT_SLUG = "stackberth";

// The platform tenant is Stackberth's own (B2C); its apps sit at the apex of
// TENANT_APP_ZONE (no tenant label). External tenants (B2B2C) nest under their
// slug. Keyed on id - the slug is display-derived and may drift.
export function isPlatformTenant(tenantId: string): boolean {
  return tenantId === PLATFORM_TENANT_ID;
}

export const PROJECT_URL = "https://github.com/anbturki/stackberth";

// Root domain every platform host hangs off (resolver subdomain rule, trusted
// origins, customDomain schema rejection). Set PLATFORM_ROOT_DOMAIN on the api
// and web services. Browser bundles always see the default, so never use it for
// client-side display or decisions: the server is the authority.
export const PLATFORM_ROOT_DOMAIN =
  process.env.PLATFORM_ROOT_DOMAIN?.trim().toLowerCase() || "localhost";
export const PLATFORM_CONSOLE_HOST = PLATFORM_ROOT_DOMAIN;
// Subdomain labels reserved for the platform console itself, under the tenant
// subdomain zone (dev = dev console at dev.example.com; prod is the apex).
// They resolve to the platform tenant, never a tenant subdomain - the resolver
// short-circuits them.
export const PLATFORM_CONSOLE_LABELS = ["dev"] as const;
// Fallback for TENANT_SUBDOMAIN_ZONE, the zone platform-issued tenant
// subdomains live under.
export const TENANT_SUBDOMAIN_ZONE_DEFAULT = PLATFORM_ROOT_DOMAIN;

// Fallback for TENANT_APP_ZONE, the zone deployed apps get their public host
// under. Distinct from the tenant portal zone (TENANT_SUBDOMAIN_ZONE).
export const TENANT_APP_ZONE_DEFAULT = PLATFORM_ROOT_DOMAIN;

// Flat internal service-to-service shorthand: `<svc>.stackberth.internal` resolves
// to the peer in the caller's own namespace (same environment). Surfaced in the
// UI and emitted into the CoreDNS template block; one source of truth for both.
export const STACKBERTH_INTERNAL_SUFFIX = "stackberth.internal";

// Header names the Next.js proxy sets after resolving the tenant from the
// incoming Host. Server components read them via lib/tenant.ts; the api
// re-resolves directly from Host so the value can be trusted here.
export const TENANT_ID_HEADER = "x-stackberth-tenant-id";
export const TENANT_SLUG_HEADER = "x-stackberth-tenant-slug";
export const TENANT_BRAND_HEADER = "x-stackberth-tenant-brand";

// host_cluster.bootstrap_state value space.
//   pending -> ready  : Tailscale OAuth client issued
//   ready   -> active : init.sh handed kubeconfig back (or admin attached one)
//   any     -> failed : bootstrap orchestration threw
export const HOST_CLUSTER_BOOTSTRAP_STATES = [
  "pending",
  "ready",
  "active",
  "failed",
] as const;
export type HostClusterBootstrapState =
  (typeof HOST_CLUSTER_BOOTSTRAP_STATES)[number];
// Keyed accessor so call sites reference `HOST_CLUSTER_BOOTSTRAP_STATE.active`
// instead of bare "active" literals. Derived from the array above (single
// source) - never re-type the values.
export const HOST_CLUSTER_BOOTSTRAP_STATE = Object.fromEntries(
  HOST_CLUSTER_BOOTSTRAP_STATES.map((s) => [s, s]),
) as { readonly [S in HostClusterBootstrapState]: S };

// Rolled-up runtime state for a service (the GET /api/services/:id runtime
// block). Single source so the API producer (rollupRuntime) and the web pill
// + pipeline panel share one closed set instead of re-declaring the union.
// Product vocabulary only - these values surface to tenants (web pill, MCP
// output), so no infra nouns.
// Lifecycle of a single running instance, product vocabulary. Maps the
// underlying scheduler phase onto a tenant-facing word (get_service_status
// output + the instance-status view). Never surface raw phase strings.
export const INSTANCE_PHASES = [
  "running",
  "starting",
  "failed",
  "stopped",
  "unknown",
] as const;
export type InstancePhase = (typeof INSTANCE_PHASES)[number];
export const INSTANCE_PHASE = Object.fromEntries(
  INSTANCE_PHASES.map((p) => [p, p]),
) as { readonly [P in InstancePhase]: P };

export const SERVICE_RUNTIME_STATES = [
  "running",
  "starting",
  "idle",
  "crashed",
  "deploy-failed",
  "deploying",
  "build-failed",
  "build-blocked",
  "building",
  "not-deployed",
] as const;
export type ServiceRuntimeState = (typeof SERVICE_RUNTIME_STATES)[number];

// Lifecycle of a service's BYO custom domain (service.customDomainStatus),
// mapped from Cloudflare-for-SaaS custom-hostname status + ssl.status. Product
// vocabulary only (surfaces to tenants via the domains tab + MCP), so no
// Cloudflare jargon leaks. The Ingress host for the custom domain is emitted
// only once the status reaches `active`.
export const SERVICE_CUSTOM_DOMAIN_STATUS = {
  PENDING_DNS: "pending_dns",
  VERIFYING: "verifying",
  ACTIVE: "active",
  ERROR: "error",
} as const;
export type ServiceCustomDomainStatus =
  (typeof SERVICE_CUSTOM_DOMAIN_STATUS)[keyof typeof SERVICE_CUSTOM_DOMAIN_STATUS];

// How a host cluster's tenant-app Ingresses are reached from the public
// internet. Drives the per-tenant wildcard DNS adapter (host-cluster-app-dns):
//   public-ip : wildcard A record -> the cluster's ingress public IP(s);
//               cert-manager + Let's Encrypt terminate TLS on the node.
//   tunnel    : wildcard CNAME -> <cfTunnelId>.cfargotunnel.com; a cloudflared
//               connector in the cluster dials out to Cloudflare's edge, so no
//               inbound public IP is needed. For NAT'd / no-public-IP clusters.
// The reach IPs live on host_cluster.ingressPublicIps (operator-supplied at
// create, editable), not read from K8s (the node may not advertise ExternalIP).
export const CLUSTER_REACH_MODES = ["public-ip", "tunnel"] as const;
export type ClusterReachMode = (typeof CLUSTER_REACH_MODES)[number];
export const CLUSTER_REACH_MODE = Object.fromEntries(
  CLUSTER_REACH_MODES.map((m) => [m, m]),
) as { readonly [M in ClusterReachMode]: M };
export const CLUSTER_REACH_MODE_DEFAULT: ClusterReachMode = "public-ip";
// Operator-facing labels for each reach mode. Single source for the create/edit
// form dropdowns, the host detail view, and the doctor's reach-method line.
export const CLUSTER_REACH_MODE_LABELS: {
  readonly [M in ClusterReachMode]: string;
} = {
  "public-ip": "Public IP",
  tunnel: "Cloudflare Tunnel",
};

// How the CONSOLE reaches a host cluster's API server. Distinct from
// CLUSTER_REACH_MODES above, which governs inbound tenant-app traffic - the two
// are independent and must not be collapsed into one knob.
//   tailscale-proxy   : the Tailscale operator's API-server proxy at the
//                       cluster's MagicDNS FQDN. Auth is the console's tailnet
//                       identity, so the kubeconfig carries no credential. This
//                       requires a kernel TUN device on the console host.
//   cf-tunnel-access  : an extra ingress rule on the cluster's existing
//                       Cloudflare Tunnel, fronted by an Access policy. Plain
//                       HTTPS on 443 with a bearer kubeconfig, so it works
//                       where TUN is unavailable - notably Cloudflare
//                       Containers, which run non-root and cannot use iptables.
export const APISERVER_REACH_MODES = [
  "tailscale-proxy",
  "cf-tunnel-access",
] as const;
export type ApiServerReachMode = (typeof APISERVER_REACH_MODES)[number];
export const APISERVER_REACH_MODE = Object.fromEntries(
  APISERVER_REACH_MODES.map((m) => [m, m]),
) as { readonly [M in ApiServerReachMode]: M };
export const APISERVER_REACH_MODE_DEFAULT: ApiServerReachMode =
  "tailscale-proxy";
// Operator-facing labels, same role as CLUSTER_REACH_MODE_LABELS: one source
// for the host detail view and the doctor's reach line.
export const APISERVER_REACH_MODE_LABELS: {
  readonly [M in ApiServerReachMode]: string;
} = {
  "tailscale-proxy": "Tailscale operator proxy",
  "cf-tunnel-access": "Cloudflare Tunnel + Access",
};

// How transactional mail (OTP delivery) leaves the platform.
//   console    - log the message, send nothing. Local dev default.
//   ses        - AWS SES.
//   cloudflare - Cloudflare Email Service over its REST API. Chosen over the
//                Workers binding because the api runs in a Container, not a
//                Worker, so no binding is reachable from it.
//   smtp       - Any mail server.
export const MAIL_PROVIDERS = ["console", "ses", "cloudflare", "smtp"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];
export const MAIL_PROVIDER = Object.fromEntries(
  MAIL_PROVIDERS.map((m) => [m, m]),
) as { readonly [M in MailProvider]: M };
export const MAIL_PROVIDER_DEFAULT: MailProvider = "console";

//   starttls - connect in plain text, then refuse to go on without TLS.
//   tls      - TLS from the first byte.
//   none     - never encrypted; a login is not allowed.
export const SMTP_SECURITY_MODES = ["starttls", "tls", "none"] as const;
export type SmtpSecurity = (typeof SMTP_SECURITY_MODES)[number];
export const SMTP_SECURITY_DEFAULT: SmtpSecurity = "starttls";

// Per-cluster gate for the KRR right-sizing tick. `off` = the tick
// skips the cluster; `recommend` = scan + log the proposed changes without
// touching pods; `apply` = persist and in-place-resize. Live tenant-pod
// mutation stays the operator's explicit per-cluster choice.
export const CAPACITY_AUTOSIZE_MODES = ["off", "recommend", "apply"] as const;
export type CapacityAutosizeMode = (typeof CAPACITY_AUTOSIZE_MODES)[number];
export const CAPACITY_AUTOSIZE_MODE = Object.fromEntries(
  CAPACITY_AUTOSIZE_MODES.map((m) => [m, m]),
) as { readonly [M in CapacityAutosizeMode]: M };
export const CAPACITY_AUTOSIZE_MODE_DEFAULT: CapacityAutosizeMode = "off";

// Tailscale tags for the in-cluster operator. Chart defaults:
// operatorConfig.defaultTags=[tag:k8s-operator] (the operator + its API server
// proxy device) and proxyConfig.defaultTags=tag:k8s (ingress/egress proxies).
// The console provisions the operator OAuth client with both; the API server
// proxy grant's dst is the operator tag. Keep in sync with install.sh.
export const TAILSCALE_OPERATOR_TAG = "tag:k8s-operator";
export const TAILSCALE_OPERATOR_PROXY_TAG = "tag:k8s";

// Ingress controller a cluster's synthesized tenant Ingresses route through.
// Per-cluster, not global (replaces the retired global DEPLOY_INGRESS_CLASS):
// host clusters run Traefik in hostNetwork mode at bringup (Cilium's north-south
// service datapath is unreliable on multi-NIC cloud nodes; install.sh stage
// traefik_install). cilium stays a legal value for clusters that opt back in.
export const INGRESS_CLASSES = ["traefik", "cilium"] as const;
export type IngressClass = (typeof INGRESS_CLASSES)[number];
export const INGRESS_CLASS = Object.fromEntries(
  INGRESS_CLASSES.map((c) => [c, c]),
) as { readonly [C in IngressClass]: C };
export const DEFAULT_INGRESS_CLASS: IngressClass = INGRESS_CLASS.traefik;

// Let's Encrypt ClusterIssuers the cert-manager addon installs. The HTTP-01
// pair solves over the Traefik ingress class; the DNS-01 pair solves via the
// Cloudflare API (no in-cluster reachability) and is the default for app +
// registry Ingresses - a multi-node Traefik DaemonSet can't route the HTTP-01
// self-check to the solver Pod. The DNS-01 issuers only install when a CF token
// is wired (CLOUDFLARE_API_TOKEN); without it cert-manager falls back to HTTP-01.
export const CLUSTER_ISSUERS = {
  httpStaging: "letsencrypt-staging",
  httpProd: "letsencrypt-prod",
  dnsStaging: "letsencrypt-dns-staging",
  dnsProd: "letsencrypt-dns",
} as const;
export type ClusterIssuer =
  (typeof CLUSTER_ISSUERS)[keyof typeof CLUSTER_ISSUERS];

// Ingress lives in Traefik (hostNetwork DaemonSet, installed at cluster bringup
// by install.sh stage traefik_install), so it is NOT a console addon.
export const HOST_CLUSTER_ADDON_KINDS = [
  "longhorn",
  "cert-manager",
  "external-dns",
  "velero",
  "kube-prometheus-stack",
  "metallb",
  "metrics-server",
  "zot",
  "cloudnative-pg",
  // KEDA is two charts: `keda` (core operator + metrics apiserver) and
  // `keda-http` (the HTTP add-on: interceptor + operator + scaler). The add-on
  // requires core installed first in the same namespace; the framework has no
  // ordering field, so that dependency is documented, not enforced.
  "keda",
  "keda-http",
  // kube-green: scheduled sleep/wake of a namespace's workloads via the
  // SleepInfo CRD. Powers time-based downscale of idle dev/staging environments
  // (peer to KEDA's demand-based scale-to-zero).
  "kube-green",
] as const;
export type HostClusterAddonKind = (typeof HOST_CLUSTER_ADDON_KINDS)[number];

// The registry a tenant's host cluster uses, chosen at host-cluster setup
// (no implicit default - the create form forces the choice):
//   zot-addon : install zot as a plugin on the host cluster (the `zot` addon)
//   byo       : bring an external registry (ECR/GCR/Docker Hub/own zot) via a
//               stored credential; nothing is installed.
// Drives resolveRegistry() (push/pull ref + auth). There is no platform/shared
// registry - it is always per-tenant.
export const REGISTRY_MODES = ["zot-addon", "byo"] as const;
export type RegistryMode = (typeof REGISTRY_MODES)[number];
export const REGISTRY_MODE = Object.fromEntries(
  REGISTRY_MODES.map((m) => [m, m]),
) as { readonly [M in RegistryMode]: M };

// Where a service's workload runs - the hexagonal deploy-target axis (peer to
// source/build/registry). "namespace" (default): an org-scoped namespace in the
// tenant's host cluster, isolated by NetworkPolicy + ResourceQuota + RBAC.
// "vcluster": a dedicated virtual cluster per org, lit up only when the optional
// vCluster addon is enabled on the host cluster. namespace is the only adapter
// built today; vcluster is a documented future adapter.
export const DEPLOY_TARGET_KINDS = ["namespace", "vcluster"] as const;
export type DeployTargetKind = (typeof DEPLOY_TARGET_KINDS)[number];
export const DEPLOY_TARGET_KIND = Object.fromEntries(
  DEPLOY_TARGET_KINDS.map((k) => [k, k]),
) as { readonly [K in DeployTargetKind]: K };

// How background work that must outlive an api restart gets executed.
// "inline" runs it in-process as a detached promise - what the console has
// always done, and what a restart loses. "duraton" hands it to the durable
// execution engine, which checkpoints each step and resumes after a restart.
// Selection is config presence (DURATON_ENGINE_URL + DURATON_API_KEY),
// resolved once in services/durable. Clearing that config is the rollback.
export const DURABLE_DISPATCHER_KINDS = ["inline", "duraton"] as const;
export type DurableDispatcherKind = (typeof DURABLE_DISPATCHER_KINDS)[number];
export const DURABLE_DISPATCHER_KIND = Object.fromEntries(
  DURABLE_DISPATCHER_KINDS.map((k) => [k, k]),
) as { readonly [K in DurableDispatcherKind]: K };

// The units of background work the dispatcher can route. Each kind maps to
// one engine event name and one workflow. Adding a kind is additive: an entry
// here, a payload schema, and a workflow file - no edits to existing adapters.
export const DURABLE_JOB_KINDS = [
  "endpoint-readiness",
  "cluster-bootstrap-watch",
] as const;
export type DurableJobKind = (typeof DURABLE_JOB_KINDS)[number];
export const DURABLE_JOB_KIND = Object.fromEntries(
  DURABLE_JOB_KINDS.map((k) => [k, k]),
) as { readonly [K in DurableJobKind]: K };

// DCV (Domain Control Validation) method used when registering a service's BYO
// custom domain as a Cloudflare-for-SaaS custom hostname. "delegated": one-time
// _acme-challenge CNAME to Cloudflare's delegation zone, then CF auto-issues and
// auto-renews forever (works before DNS cutover). "txt": a per-cert TXT record
// the customer adds each issuance - the fallback when a customer won't delegate.
// Both ride Cloudflare's ssl.method "txt"; the mapping is dcvMethodToCfSslMethod
// in the cloudflare client.
export const SERVICE_CUSTOM_DOMAIN_DCV_METHODS = {
  DELEGATED: "delegated",
  TXT: "txt",
} as const;
export type ServiceCustomDomainDcvMethod =
  (typeof SERVICE_CUSTOM_DOMAIN_DCV_METHODS)[keyof typeof SERVICE_CUSTOM_DOMAIN_DCV_METHODS];

// Where a tenant's resource plan is resolved from - the hexagonal plan-catalog
// axis. "platform-default": derived from the cluster's tier (TIER_SPECS) + the
// admin resourceOverrides; the only source today. "reseller-catalog": a
// tenant-scoped catalog row a reseller clones/overrides from platform templates
// (deferred). Callers depend on resolvePlanCatalog(), never a kind.
export const PLAN_CATALOG_KINDS = [
  "platform-default",
  "reseller-catalog",
] as const;
export type PlanCatalogKind = (typeof PLAN_CATALOG_KINDS)[number];
export const PLAN_CATALOG_KIND = Object.fromEntries(
  PLAN_CATALOG_KINDS.map((k) => [k, k]),
) as { readonly [K in PlanCatalogKind]: K };

// Usage metering. A meter is a named aggregation that yields one quantity per
// subject (tenant/app) per window. compute/memory/build-minutes
// are synthesized from desired state (services.cpu/memory/replicas) + our own
// lifecycle timestamps (service_deploys, build_jobs) - reserved requests x
// uptime, zero metrics pipeline. egress/object-storage need an external data
// source (network sampling / bucket size) and stay unmetered until one is wired;
// no meter ever fabricates a value. Callers key exhaustive switches on the kind.
export const METER_KINDS = [
  "compute",
  "memory",
  "build-minutes",
  "egress",
  "object-storage",
] as const;
export type MeterKind = (typeof METER_KINDS)[number];
export const METER_KIND = Object.fromEntries(
  METER_KINDS.map((k) => [k, k]),
) as { readonly [K in MeterKind]: K };

// How a meter reduces its events/samples to one quantity (the Orb/OpenMeter/Lago
// model - a meter is a query, not a pre-incremented counter, so meters can be
// added retroactively). weighted_sum is Lago's time-proration: the aggregation
// compute + memory need to turn periodic desired state into request x uptime.
export const METER_AGGREGATIONS = [
  "count",
  "sum",
  "max",
  "unique_count",
  "latest",
  "weighted_sum",
] as const;
export type MeterAggregation = (typeof METER_AGGREGATIONS)[number];

// A meter's standing against its granted allowance for the active window.
// near-limit crosses a configurable threshold (see METER_NEAR_LIMIT_PCT);
// over-limit means used exceeds limit (strictly greater; exactly at the limit
// stays near-limit), with the overage surfaced separately.
export const METER_STATUSES = ["ok", "near-limit", "over-limit"] as const;
export type MeterStatus = (typeof METER_STATUSES)[number];
export const METER_STATUS = Object.fromEntries(
  METER_STATUSES.map((s) => [s, s]),
) as { readonly [S in MeterStatus]: S };

// Whether a meter is actually being measured. A meter with no wired data source
// (egress/object-storage before its sampler lands) is "unmetered" - the UI shows
// "not yet metered" instead of a fabricated number. Discriminant for MeterView.
export const METER_VIEW_STATES = ["metered", "unmetered"] as const;
export type MeterViewState = (typeof METER_VIEW_STATES)[number];

// Entitlement shapes (OpenMeter's three types): metered = a burn-down balance
// (e.g. compute-hours/window), boolean = a feature on/off (custom domains),
// static = a config ceiling (max instances). This feature surfaces metered
// today; boolean/static ride the same port when the deploy path enforces them.
export const ENTITLEMENT_TYPES = ["metered", "boolean", "static"] as const;
export type EntitlementType = (typeof ENTITLEMENT_TYPES)[number];

// Canonical base unit a meter's quantity is expressed in on the wire. The UI
// scales bytes -> GB/TB and byte-hours -> GB-hr/TB-hr for display; the API value
// is always the base unit so formatting can't drift across web/MCP surfaces.
export const METER_UNITS = [
  "vcpu-hour",
  "byte-hour",
  "minute",
  "byte",
] as const;
export type MeterUnit = (typeof METER_UNITS)[number];

// Each meter kind has exactly one canonical unit. Single source shared by the
// meter service, the API/MCP view, and the UI formatter.
export const METER_KIND_UNITS: Record<MeterKind, MeterUnit> = {
  compute: "vcpu-hour",
  memory: "byte-hour",
  "build-minutes": "minute",
  egress: "byte",
  "object-storage": "byte",
};

// Fraction of a meter's granted allowance at which it flips ok -> near-limit.
// One named source so the API status derivation and any UI hint agree.
export const METER_NEAR_LIMIT_PCT = 80;

// How often a metered entitlement's balance resets (OpenMeter's grant model). month is the default - it matches the Usage page's
// windowed budget ("resets Aug 1"). billing-cycle is deferred until billing
// exists; it lands here as a pure add when it does.
export const GRANT_RESET_PERIODS = ["day", "week", "month"] as const;
export type GrantResetPeriod = (typeof GRANT_RESET_PERIODS)[number];

// Whether exceeding a metered allowance blocks (hard) or is tracked-but-allowed
// (soft). Default soft: workloads keep running past a limit and the overage is
// surfaced to the org owner. hard gates the deploy path later.
export const GRANT_ENFORCEMENTS = ["soft", "hard"] as const;
export type GrantEnforcement = (typeof GRANT_ENFORCEMENTS)[number];

// Lifecycle of a tenant's "request limit increase" (Usage page action). Opens
// as `open`; a platform admin later resolves or declines it. Closed set so the
// value space has one source; the DB column default mirrors `open`.
export const LIMIT_INCREASE_REQUEST_STATUSES = [
  "open",
  "resolved",
  "declined",
] as const;
export type LimitIncreaseRequestStatus =
  (typeof LIMIT_INCREASE_REQUEST_STATUSES)[number];
export const LIMIT_INCREASE_REQUEST_STATUS = Object.fromEntries(
  LIMIT_INCREASE_REQUEST_STATUSES.map((s) => [s, s]),
) as { readonly [S in LimitIncreaseRequestStatus]: S };

// Fill percentages of a self-imposed spend cap at which the tenant is alerted
// (Vercel spend-management model: notify at 50/75/100%). Fixed platform set - one
// source shared by the evaluation, the API/MCP view, and the settings UI; a
// per-tenant editable threshold list lands later as a pure add. Ascending; 100 is
// the cap itself (the point the optional pause action fires).
export const SPEND_CAP_ALERT_THRESHOLDS = [50, 75, 100] as const;
export type SpendCapAlertThreshold =
  (typeof SPEND_CAP_ALERT_THRESHOLDS)[number];

// Scheduled downscale policy for a (non-production) environment, applied by
// kube-green's SleepInfo CRD:
//   off            : no scheduled sleep.
//   nights         : asleep 20:00-08:00 UTC every day (weekends awake daytime).
//   nights-weekends: asleep 20:00-08:00 UTC on weekdays AND all weekend (no
//                    weekend wake trigger fires, so it stays down Fri 20:00 ->
//                    Mon 08:00).
// The concrete SleepInfo schedule for each is derived in
// stackberth-core/manifest/sleep-info. Production environments never sleep.
export const SLEEP_SCHEDULES = ["off", "nights", "nights-weekends"] as const;
export type SleepSchedule = (typeof SLEEP_SCHEDULES)[number];
export const SLEEP_SCHEDULE = Object.fromEntries(
  SLEEP_SCHEDULES.map((s) => [s, s]),
) as { readonly [S in SleepSchedule]: S };
export const SLEEP_SCHEDULE_DEFAULT: SleepSchedule = "off";

// Container port a service is assumed to listen on when nothing better is
// known. Only reached when the port is neither supplied by the caller nor
// derivable from the image's own EXPOSE - see serviceService.create.
export const DEFAULT_SERVICE_PORT = 3000;

// Health/diagnostic verdict shared by the live cluster health check, the
// cluster doctor, and the boot-time config preflight. Ascending severity:
// ok = healthy; progressing = not converged yet but expected to resolve on its
// own (a node mid-join, a CNI pod still starting); warn = degraded but serving;
// fail = broken/unconfigured.
//
// progressing exists because three states forced a joining node to be reported
// as `fail`, which rendered as "Cluster health failing" seconds after an
// operator added a worker - alarming, and wrong.
export const CHECK_STATUSES = ["ok", "progressing", "warn", "fail"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export const CHECK_STATUS = Object.fromEntries(
  CHECK_STATUSES.map((s) => [s, s]),
) as { readonly [S in CheckStatus]: S };

// Doctor check grouping: which pillar a diagnostic belongs to. Shared by the
// backend cluster-doctor service (produces) and the web doctor panel (renders).
export const DOCTOR_CATEGORIES = ["config", "reach", "addons"] as const;
export type DoctorCategory = (typeof DOCTOR_CATEGORIES)[number];
export const DOCTOR_CATEGORY = Object.fromEntries(
  DOCTOR_CATEGORIES.map((c) => [c, c]),
) as { readonly [C in DoctorCategory]: C };

export const HOST_CLUSTER_ADDON_STATES = [
  "pending",
  "installing",
  "installed",
  "uninstalling",
  "failed",
] as const;
export type HostClusterAddonState = (typeof HOST_CLUSTER_ADDON_STATES)[number];

export const ADDON_STATE = Object.fromEntries(
  HOST_CLUSTER_ADDON_STATES.map((s) => [s, s]),
) as { readonly [S in HostClusterAddonState]: S };

// Addons the operator can install with one click - no required inputs from
// the install dialog. external-dns (apiToken), velero (s3 creds), metallb
// (addressRange) all need operator data and stay click-to-configure tiles in
// the InstallAddonDialog.
export const RECOMMENDED_NO_INPUT_ADDONS: readonly HostClusterAddonKind[] = [
  "longhorn",
  "kube-prometheus-stack",
];

// Built-in required components: installed by default when a host cluster becomes
// active, never opt-in tiles and never manually uninstallable (a host is not
// functional without them). cert-manager is required because the deploy synth
// unconditionally annotates every public Ingress with its ClusterIssuer;
// metrics-server because the synth emits CPU-utilization HPAs (autoscaling/v2)
// that stall at <unknown>/target without metrics.k8s.io; cloudnative-pg because
// managed databases need the operator present. All three are cluster-agnostic
// (config/K3s defaults, no per-cluster input). The image registry (zot) is also
// required, but only when the cluster runs registryMode=zot-addon, so it is
// resolved per-cluster by requiredHostClusterAddons() rather than listed here.
// Network (Cilium) is required via install.sh, not an addon; backup joins later.
export const CORE_HOST_CLUSTER_ADDONS: readonly HostClusterAddonKind[] = [
  "cert-manager",
  "metrics-server",
  "cloudnative-pg",
];

// The full required-addon set for one cluster: the always-on core plus the image
// registry when the cluster hosts its own (zot-addon). byo clusters bring an
// external registry, so zot is neither installed nor required. Single source of
// truth shared by the auto-installer, the doctor, and the install/uninstall
// guards, so "auto-installed", "checked as required", and "locked from manual
// management" can never drift apart.
export function requiredHostClusterAddons(
  registryMode: RegistryMode,
): HostClusterAddonKind[] {
  const required: HostClusterAddonKind[] = [...CORE_HOST_CLUSTER_ADDONS];
  if (registryMode === REGISTRY_MODE["zot-addon"]) required.push("zot");
  return required;
}

// Optional addons surfaced as manual install tiles. Required addons are NOT here
// (they auto-install and are locked); this list is the genuinely opt-in set that
// an operator chooses per cluster. Only filters the install catalog -
// already-installed addons still show their status regardless. Widen as addons
// become production-ready.
export const VISIBLE_HOST_CLUSTER_ADDONS: readonly HostClusterAddonKind[] = [
  "keda",
  "keda-http",
  "kube-green",
];

// K3s defaults for pod + service CIDRs. Used by NetworkPolicy synth for
// the "egress to 0.0.0.0/0 except cluster CIDRs" allow rule. If k3s defaults
// ever change, update these.
export const K3S_POD_CIDR = "10.42.0.0/16";
export const K3S_SERVICE_CIDR = "10.43.0.0/16";

// Ranges tenant code must never reach: cluster-internal, private networks,
// link-local (cloud metadata) and carrier-grade NAT (tailnet addresses).
export const TENANT_EGRESS_BLOCKED_CIDRS = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "100.64.0.0/10",
] as const;

// The CloudNativePG operator's namespace. It watches all namespaces cluster-
// wide, so tenant `Cluster` CRs reconcile without per-namespace config; tenant
// namespaces allow ingress from it (operator -> instance status probe).
export const CNPG_SYSTEM_NAMESPACE = "cnpg-system";
