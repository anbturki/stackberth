import { z } from "zod";
import { APISERVER_REACH_MODES } from "../constants";

export const approveDeviceInputSchema = z.object({
  userCode: z.string().min(1).max(32),
});
export type ApproveDeviceInput = z.infer<typeof approveDeviceInputSchema>;

export const CLUSTER_NODE_ROLES = ["server", "agent"] as const;
export type ClusterNodeRole = (typeof CLUSTER_NODE_ROLES)[number];
export const CLUSTER_NODE_ROLE = Object.fromEntries(
  CLUSTER_NODE_ROLES.map((r) => [r, r]),
) as { readonly [R in ClusterNodeRole]: R };

// Preflight checks reported by install.sh / join.sh at bind-intent time.
// status='ok' = passed; 'warn' = passed with caveat (e.g. ufw active);
// 'fail' = check failed but install.sh continued (rare; fatal failures die
// before bind-intent and never reach here). Bind-intent is public, so the
// admin approval page is the trust gate that lets the operator judge.
export const PREFLIGHT_CHECK_STATUSES = ["ok", "warn", "fail"] as const;
export type PreflightCheckStatus = (typeof PREFLIGHT_CHECK_STATUSES)[number];

export const preflightCheckSchema = z.object({
  label: z.string().min(1).max(200),
  status: z.enum(PREFLIGHT_CHECK_STATUSES),
  detail: z.string().max(500).optional(),
});
export type PreflightCheck = z.infer<typeof preflightCheckSchema>;

// 64-entry cap is generous: real preflights are ~10 entries.
export const preflightSummarySchema = z.array(preflightCheckSchema).max(64);
export type PreflightSummary = z.infer<typeof preflightSummarySchema>;

export const bindDeviceIntentInputSchema = z.object({
  userCode: z.string().min(1).max(32),
  hostClusterId: z.string().min(1),
  role: z.enum(CLUSTER_NODE_ROLES).default("server"),
  preflightSummary: preflightSummarySchema.optional(),
});
export type BindDeviceIntentInput = z.infer<typeof bindDeviceIntentInputSchema>;

export const denyDeviceInputSchema = z.object({
  userCode: z.string().min(1).max(32),
});
export type DenyDeviceInput = z.infer<typeof denyDeviceInputSchema>;

export const fetchBootstrapCredentialsInputSchema = z.object({
  deviceCode: z.string().min(1),
});
export type FetchBootstrapCredentialsInput = z.infer<
  typeof fetchBootstrapCredentialsInputSchema
>;

// 256KB schema cap mirrors the service-layer assertValidKubeconfig byte cap;
// schema cap is the first-line DoS defense before parse work runs.
const MAX_KUBECONFIG_BYTES = 256 * 1024;

export const handbackInputSchema = z.object({
  deviceCode: z.string().min(1),
  kubeconfigYaml: z.string().min(1).max(MAX_KUBECONFIG_BYTES),
  // K3s server node-token. Required: agents need it to join via /issue-join.
  // Cap at 512 chars; node-tokens are ~150-200 chars in K3s 1.34.
  k3sJoinToken: z.string().min(1).max(512),
});
export type HandbackInput = z.infer<typeof handbackInputSchema>;

export const BOOTSTRAP_STAGES = [
  "preflight",
  "device_auth",
  "fetch_credentials",
  "tailscale_up",
  "k3s_install",
  "cilium_install",
  "traefik_install",
  "cloudflared_install",
  "tailscale_operator",
  "node_ip_selfheal",
  "handback",
  "done",
] as const;
export type BootstrapStage = (typeof BOOTSTRAP_STAGES)[number];

// The stages join.sh runs, in its order. Every other stage is server-only, so an
// agent timeline rendered from the full set would show them as never-starting.
export const AGENT_BOOTSTRAP_STAGES = [
  "preflight",
  "device_auth",
  "fetch_credentials",
  "tailscale_up",
  "k3s_install",
  "node_ip_selfheal",
  "done",
] as const satisfies readonly BootstrapStage[];

// install.sh runs exactly one of these, picked by the cluster's apiserverReachMode.
export const APISERVER_REACH_BOOTSTRAP_STAGES = [
  "cloudflared_install",
  "tailscale_operator",
] as const satisfies readonly BootstrapStage[];

export const BOOTSTRAP_EVENT_STATUSES = ["start", "end", "error"] as const;
export type BootstrapEventStatus = (typeof BOOTSTRAP_EVENT_STATUSES)[number];
export const BOOTSTRAP_EVENT_STATUS = Object.fromEntries(
  BOOTSTRAP_EVENT_STATUSES.map((s) => [s, s]),
) as { readonly [S in BootstrapEventStatus]: S };

export const reportBootstrapProgressInputSchema = z.object({
  deviceCode: z.string().min(1),
  stage: z.enum(BOOTSTRAP_STAGES),
  status: z.enum(BOOTSTRAP_EVENT_STATUSES),
  message: z.string().max(2048).nullish(),
  durationMs: z.number().int().nonnegative().nullish(),
});
export type ReportBootstrapProgressInput = z.infer<
  typeof reportBootstrapProgressInputSchema
>;

export const bootstrapEventSchema = z.object({
  id: z.string(),
  stage: z.string(),
  status: z.string(),
  message: z.string().nullable(),
  durationMs: z.number().nullable(),
  occurredAt: z.string(),
});
export type BootstrapEvent = z.infer<typeof bootstrapEventSchema>;

export const handbackResponseSchema = z.object({
  hostClusterId: z.string(),
  hostClusterSlug: z.string(),
  bootstrapState: z.string(),
});
export type HandbackResponse = z.infer<typeof handbackResponseSchema>;

// DNS label charset (RFC 1123): lowercase letters, digits, hyphens; can't
// start or end with a hyphen. Lowercased upstream so the cluster_node unique
// index doesn't see 'NODE' and 'node' as different rows.
const DNS_LABEL_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export const fetchJoinCredentialsInputSchema = z.object({
  deviceCode: z.string().min(1),
  hostname: z
    .string()
    .min(1)
    .max(63)
    .transform((s) => s.toLowerCase())
    .pipe(z.string().regex(DNS_LABEL_REGEX)),
});
export type FetchJoinCredentialsInput = z.infer<
  typeof fetchJoinCredentialsInputSchema
>;

export const joinCredentialsResponseSchema = z.object({
  hostClusterId: z.string(),
  hostClusterSlug: z.string(),
  tailscaleTag: z.string(),
  tailscaleHostname: z.string(),
  tailscaleAuthKey: z.string(),
  // K3s server URL (control-plane apiserver) on the tailnet.
  k3sUrl: z.string(),
  k3sJoinToken: z.string(),
  clusterNodeId: z.string(),
});
export type JoinCredentialsResponse = z.infer<
  typeof joinCredentialsResponseSchema
>;

export const CLUSTER_NODE_JOIN_STATES = [
  "joining",
  "ready",
  "notReady",
  "failed",
] as const;
export type ClusterNodeJoinState = (typeof CLUSTER_NODE_JOIN_STATES)[number];
export const CLUSTER_NODE_JOIN_STATE = Object.fromEntries(
  CLUSTER_NODE_JOIN_STATES.map((s) => [s, s]),
) as { readonly [S in ClusterNodeJoinState]: S };

export const clusterNodeSchema = z.object({
  id: z.string(),
  hostClusterId: z.string(),
  role: z.enum(CLUSTER_NODE_ROLES),
  hostname: z.string(),
  k3sNodeName: z.string().nullable(),
  joinState: z.string(),
  joinError: z.string().nullable(),
  joinedAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ClusterNode = z.infer<typeof clusterNodeSchema>;

export const bootstrapCredentialsResponseSchema = z.object({
  hostClusterId: z.string(),
  hostClusterSlug: z.string(),
  tenantSlug: z.string(),
  tailscaleTag: z.string(),
  tailscaleHostname: z.string(),
  // Server-issued single-use auth key (tags match the per-cluster OAuth
  // client). The box uses this directly; the OAuth client itself never
  // leaves the server.
  tailscaleAuthKey: z.string(),
  kubeconfigYaml: z.string().nullable(),
  // Which path the console uses to reach this cluster's API server. install.sh
  // branches on it: the operator* fields are populated for tailscale-proxy,
  // cloudflaredTunnelToken for cf-tunnel-access. Exactly one pair is non-null.
  apiserverReachMode: z.enum(APISERVER_REACH_MODES),
  // Tailscale operator inputs for install.sh's helm install. The operator's
  // API server proxy (reachable at operatorHostname.<tailnet>) is how the
  // console reaches this cluster. The OAuth client is the second per-cluster
  // client (devices:core + auth_keys). Null under cf-tunnel-access, where the
  // operator is never installed.
  operatorHostname: z.string(),
  operatorOauthClientId: z.string().nullable(),
  operatorOauthClientSecret: z.string().nullable(),
  // Connector token for the in-cluster cloudflared under cf-tunnel-access.
  // install.sh applies the connector with it; the tunnel itself was created
  // console-side at bootstrap. Null under tailscale-proxy.
  cloudflaredTunnelToken: z.string().nullable(),
});
export type BootstrapCredentialsResponse = z.infer<
  typeof bootstrapCredentialsResponseSchema
>;
