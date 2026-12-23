import {
  APISERVER_REACH_MODE_DEFAULT,
  type ApiServerReachMode,
  CAPACITY_AUTOSIZE_MODE_DEFAULT,
  type CapacityAutosizeMode,
  CLUSTER_REACH_MODE_DEFAULT,
  type ClusterReachMode,
  HOST_CLUSTER_BOOTSTRAP_STATE,
  type HostClusterBootstrapState,
  REGISTRY_MODE,
  type RegistryMode,
} from "@aliturki/stackberth-common/constants";
import {
  CLUSTER_TIER,
  type ClusterTier,
  type ResourceOverrides,
} from "@aliturki/stackberth-common/schemas";
import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { tenant } from "./tenants";

export const hostCluster = pgTable(
  "host_cluster",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    region: text("region").notNull(),
    provider: text("provider").notNull(),
    // Stored (not recomputed) so a tenant.slug rename doesn't strand machines.
    tailscaleTag: text("tailscale_tag").notNull(),
    clusterMeshGroupId: text("cluster_mesh_group_id"),
    bootstrapState: text("bootstrap_state")
      .$type<HostClusterBootstrapState>()
      .notNull()
      .default(HOST_CLUSTER_BOOTSTRAP_STATE.pending),
    bootstrapError: text("bootstrap_error"),
    reachMode: text("reach_mode")
      .$type<ClusterReachMode>()
      .notNull()
      .default(CLUSTER_REACH_MODE_DEFAULT),
    // Which path the console takes to this cluster's API server. Defaults to
    // the Tailscale proxy because that is how every existing cluster is
    // already reachable; new clusters opt into the tunnel path explicitly.
    apiserverReachMode: text("apiserver_reach_mode")
      .$type<ApiServerReachMode>()
      .notNull()
      .default(APISERVER_REACH_MODE_DEFAULT),
    ingressPublicIps: text("ingress_public_ips")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // reachMode=tunnel only: the Cloudflare Tunnel id (the wildcard CNAME
    // target is <cfTunnelId>.cfargotunnel.com) + its connector token, stored
    // encrypted (base64(iv||ct||tag)) so it can be re-applied to a rebuilt
    // connector without re-issuing. Both null for public-ip clusters.
    cfTunnelId: text("cf_tunnel_id"),
    cfTunnelTokenEncryptedB64: text("cf_tunnel_token_encrypted_b64"),
    // apiserverReachMode=cf-tunnel-access only: the Access application guarding
    // this cluster's API server hostname, and the service token the console
    // presents to pass it. Cloudflare discloses the client secret exactly once,
    // at creation, so losing this row means rotating the token - it cannot be
    // read back. Null for tailscale-proxy clusters.
    cfAccessAppId: text("cf_access_app_id"),
    cfAccessServiceTokenId: text("cf_access_service_token_id"),
    cfAccessClientId: text("cf_access_client_id"),
    cfAccessClientSecretEncryptedB64: text(
      "cf_access_client_secret_encrypted_b64",
    ),
    registryMode: text("registry_mode")
      .$type<RegistryMode>()
      .notNull()
      .default(REGISTRY_MODE["zot-addon"]),
    capacityAutosizeMode: text("capacity_autosize_mode")
      .$type<CapacityAutosizeMode>()
      .notNull()
      .default(CAPACITY_AUTOSIZE_MODE_DEFAULT),
    // Per-tenant plan default (one cluster per tenant). Source for the
    // tier-derived ResourceQuota/LimitRange synthesized per tenant namespace,
    // resolved via the PlanCatalogPort. The tier on the dormant vcluster
    // `clusters` table is unrelated; this is the live namespace-path source.
    tier: text("tier")
      .$type<ClusterTier>()
      .notNull()
      .default(CLUSTER_TIER.HOBBY),
    // Admin-set deep-merge overrides on top of the tier template.
    resourceOverrides: jsonb("resource_overrides").$type<ResourceOverrides>(),
    // Derived from slug when null; stored only if overridden.
    registryHost: text("registry_host"),
    registryStorageBucket: text("registry_storage_bucket"),
    registryStorageEndpoint: text("registry_storage_endpoint"),
    registryStorageCredsEncryptedB64: text(
      "registry_storage_creds_encrypted_b64",
    ),
    tailscaleOauthClientId: text("tailscale_oauth_client_id"),
    tailscaleOauthClientSecretEncryptedB64: text(
      "tailscale_oauth_client_secret_encrypted_b64",
    ),
    tailscaleOperatorOauthClientId: text("tailscale_operator_oauth_client_id"),
    tailscaleOperatorOauthClientSecretEncryptedB64: text(
      "tailscale_operator_oauth_client_secret_encrypted_b64",
    ),
    kubeconfigEncryptedB64: text("kubeconfig_encrypted_b64"),
    kubeconfigAttachedAt: timestamp("kubeconfig_attached_at", {
      mode: "date",
      withTimezone: true,
    }),
    k3sJoinTokenEncryptedB64: text("k3s_join_token_encrypted_b64"),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("host_cluster_tenant_slug_uidx")
      .on(t.tenantId, t.slug)
      .where(sql`${t.deletedAt} IS NULL`),
    uniqueIndex("host_cluster_tailscale_tag_uidx")
      .on(t.tailscaleTag)
      .where(sql`${t.deletedAt} IS NULL`),
    index("host_cluster_tenant_idx").on(t.tenantId),
  ],
);

export type HostClusterRow = typeof hostCluster.$inferSelect;
export type HostClusterInsert = typeof hostCluster.$inferInsert;
