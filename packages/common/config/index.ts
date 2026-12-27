import { z } from "zod";
import {
  APISERVER_REACH_MODE_DEFAULT,
  APISERVER_REACH_MODES,
  MAIL_PROVIDER,
  MAIL_PROVIDER_DEFAULT,
  MAIL_PROVIDERS,
  PLATFORM_ROOT_DOMAIN,
  SERVICE_CUSTOM_DOMAIN_DCV_METHODS,
  SMTP_SECURITY_DEFAULT,
  SMTP_SECURITY_MODES,
} from "../constants";

// Single source of truth for env config. Both api and any other process that
// needs config reads from here. Validation happens at first access.

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().default(3601),

  DATABASE_URL: z.string().url(),
  BETTER_AUTH_URL: z.string().url(),
  BETTER_AUTH_SECRET: z.string().min(32),

  // Passwordless auth. Google OAuth (OIDC) is the primary sign-in; email OTP
  // is the fallback. Both optional/feature-gated: absent Google creds just
  // drop the social provider; absent SES config falls back to MAIL_PROVIDER
  // "console" (logs the OTP instead of sending it) so local dev works offline.
  //
  // GOOGLE_CLIENT_ID/SECRET must be set together (a client id with no secret
  // is a misconfig). Redirect URI to register on the OAuth client:
  //   <BETTER_AUTH_URL or public origin>/api/auth/callback/google
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // Transactional email (OTP delivery). EMAIL_FROM overrides the derived
  // no-reply@<root-domain> sender; EMAIL_REPLY_TO is optional. The default
  // logs the OTP and sends nothing, so local dev needs no mail credentials.
  //
  // ses uses explicit keys rather than the ambient AWS credential chain to stay
  // portable off-AWS. cloudflare needs CLOUDFLARE_EMAIL_API_TOKEN plus
  // CF_ACCOUNT_ID, and the sending domain must be verified in that account.
  MAIL_PROVIDER: z.enum(MAIL_PROVIDERS).default(MAIL_PROVIDER_DEFAULT),
  ALLOW_CONSOLE_MAIL: z.stringbool().default(false),
  CLOUDFLARE_EMAIL_API_TOKEN: z.string().optional(),

  // Reach path assigned to NEWLY bootstrapped host clusters. Existing clusters
  // keep whatever is on their row, so flipping this rolls the fleet forward
  // without touching anything already running - and a single cluster can still
  // be moved ahead of the rest by changing its row.
  APISERVER_REACH_MODE: z
    .enum(APISERVER_REACH_MODES)
    .default(APISERVER_REACH_MODE_DEFAULT),
  SES_REGION: z.string().optional(),
  SES_ACCESS_KEY_ID: z.string().optional(),
  SES_SECRET_ACCESS_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURITY: z.enum(SMTP_SECURITY_MODES).default(SMTP_SECURITY_DEFAULT),
  SMTP_USERNAME: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  EMAIL_REPLY_TO: z.string().optional(),

  // Name on the sign-in page and in emails. scripts/seed-platform.ts writes it
  // to the platform tenant.
  STACKBERTH_PLATFORM_NAME: z.string().trim().min(1).optional(),

  // Public origin the console is reachable at from outside (CF Tunnel in dev,
  // the public hostname in prod). Distinct from BETTER_AUTH_URL (the api's
  // internal bind URL). The web service already reads STACKBERTH_PUBLIC_ORIGIN;
  // the api needs it too for the registry token realm advertised to tenant
  // cluster nodes: kubelet does the Docker token-auth dance against
  // <STACKBERTH_PUBLIC_ORIGIN>/api/registry/token (it ignores the in-hand
  // registrytoken that BuildKit uses). Absent = the zot addon install fails
  // closed with a clear message; tenant pulls would 404 the realm otherwise.
  STACKBERTH_PUBLIC_ORIGIN: z.string().url().optional(),

  // 32-byte AES-256 root key for provider_credentials.payload_encrypted_b64.
  STACKBERTH_CREDENTIALS_ENC_KEY: z.string().min(40), // base64(32 bytes) ~= 44 chars

  // GitHub App secrets. Set when the App registration step is done; absent
  // means the install routes will 503 (MisconfiguredError).
  // PRIVATE_KEY_BASE64: base64-encoded PEM. Avoids the multi-line escape
  // pain of storing raw PEM in env vars; decoded at point of use.
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY_BASE64: z.string().optional(),
  GITHUB_APP_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_APP_CLIENT_ID: z.string().optional(),
  GITHUB_APP_CLIENT_SECRET: z.string().optional(),
  // The App's marketplace slug. Used to build the install URL
  // https://github.com/apps/<SLUG>/installations/new?state=...
  GITHUB_APP_SLUG: z.string().optional(),

  // Managed-build pipeline. Set when the host cluster has stackberth-
  // registry + the stackberth-builds namespace provisioned. Absent values
  // mean the build worker stays disabled and routes return 503 with a
  // clear message.
  //
  // BUILD_NAMESPACE: host-cluster namespace where build Jobs land.
  // BUILDKIT_IMAGE: rootless variant; pin by tag (digest in prod via
  //   an env override).
  // GIT_CLONE_IMAGE: clones the tenant repo at the target SHA. Pinned
  //   to a tagged stable release.
  // FETCH_SOURCE_IMAGE: downloads + extracts a tenant-uploaded archive for
  //   upload-source builds. Defaults to the alpine/git base, which already
  //   ships ca-certificates + busybox wget/tar/unzip, so the step needs no
  //   apk/root. Override it if a purpose-built image is baked.
  // MAX_CONCURRENT_BUILDS: hard cap on parallel in-flight builds. v1
  //   ships global; per-org tier-based caps land later.
  // BUILD_PRIORITY_CLASS: PriorityClass set on build Pods so they run below
  //   default-priority tenant work and never preempt. Empty string disables
  //   the field (set it only once the class is synced live, or pods fail
  //   admission referencing a missing class). Synced via cluster GitOps
  //   manifests/stackberth-priority-classes/.
  // BUILD_MEMORY_REQUEST / BUILD_MEMORY_LIMIT: the limit also drives the
  //   LimitRange max + ResourceQuota (single knob). Node must have the limit
  //   schedulable or the build hangs Pending.
  BUILD_NAMESPACE: z.string().default("stackberth-builds"),
  BUILDKIT_IMAGE: z.string().default("moby/buildkit:v0.30.0-rootless"),
  GIT_CLONE_IMAGE: z.string().default("alpine/git:v2.52.0"),
  FETCH_SOURCE_IMAGE: z.string().default("alpine/git:v2.52.0"),
  REGISTRY_JWT_ISSUER: z.string().default("stackberth-console"),
  REGISTRY_JWT_AUDIENCE: z.string().default("stackberth-registry"),
  MAX_CONCURRENT_BUILDS: z.coerce.number().int().min(1).default(1),
  BUILD_PRIORITY_CLASS: z.string().default("stackberth-build"),
  BUILD_MEMORY_REQUEST: z.string().default("1Gi"),
  BUILD_MEMORY_LIMIT: z.string().default("6Gi"),

  // Valkey RDB-to-S3 backup CronJob. All four must be set together;
  // any unset and managed-service.service skips backup synth + logs once.
  // Interim shared bucket until per-tenant R2 provisioning exists.
  R2_VALKEY_BACKUPS_ACCESS_KEY_ID: z.string().optional(),
  R2_VALKEY_BACKUPS_SECRET_ACCESS_KEY: z.string().optional(),
  R2_VALKEY_BACKUPS_ENDPOINT: z.string().url().optional(),
  R2_VALKEY_BACKUPS_BUCKET: z.string().optional(),

  // Source-archive store (R2, S3-compatible). Browser uploads a
  // tarball via a presigned PUT; the build Job fetches it via a presigned
  // GET. ENDPOINT/BUCKET/ACCESS_KEY_ID/SECRET_ACCESS_KEY must be set
  // together for upload builds; absent = the source-upload routes fail
  // closed ("not configured. Contact the platform admin.").
  // REGION is "auto" for R2 (it ignores region but the S3 SDK requires
  // one - https://developers.cloudflare.com/r2/api/s3/api/). MAX_BYTES is
  // enforced server-side via head() after upload, not a presign condition.
  // Default 2 GiB: code archives can be large, and the browser PUTs the
  // tarball straight to R2 (a single presigned PUT tops out at ~5 GiB), so
  // this is not routed through the 100 MB Cloudflare proxy body limit.
  SOURCE_ARCHIVE_ENDPOINT: z.string().url().optional(),
  SOURCE_ARCHIVE_BUCKET: z.string().optional(),
  SOURCE_ARCHIVE_ACCESS_KEY_ID: z.string().optional(),
  SOURCE_ARCHIVE_SECRET_ACCESS_KEY: z.string().optional(),
  SOURCE_ARCHIVE_REGION: z.string().default("auto"),
  SOURCE_ARCHIVE_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(2_147_483_648),

  // Orphan-archive GC: an uploaded source archive with no owning service and
  // no owning build_job is deleted once it is older than this many hours.
  // Covers abandoned uploads (presigned + confirmed, but the create-app submit
  // never landed). Generous default so an in-progress upload is never swept.
  SOURCE_ARCHIVE_ORPHAN_TTL_HOURS: z.coerce
    .number()
    .int()
    .positive()
    .default(24),

  // Platform-default object storage for the zot registry addon, used when a
  // tenant does not supply their own bucket at install time. The zot S3 storage
  // driver reads ACCESS_KEY_ID/SECRET via env (AWS default credential chain);
  // ENDPOINT is the R2 S3 endpoint, REGION "auto" per R2 (the SDK requires a
  // value, R2 ignores it - matches SOURCE_ARCHIVE_REGION). A tenant overrides
  // any of these per-install via valuesOverride to point zot at their own store.
  REGISTRY_STORAGE_ENDPOINT: z.string().url().optional(),
  REGISTRY_STORAGE_BUCKET: z.string().optional(),
  REGISTRY_STORAGE_ACCESS_KEY_ID: z.string().optional(),
  REGISTRY_STORAGE_SECRET_ACCESS_KEY: z.string().optional(),
  REGISTRY_STORAGE_REGION: z.string().default("auto"),

  // The Cloudflare account the platform provisions R2 buckets into.
  // Platform-mode object-store provisioning needs this + CF_ACCOUNT_API_TOKEN;
  // absent = tenants must supply their own CF credential via
  // provider_credentials.
  CF_ACCOUNT_ID: z.string().optional(),
  // Cloudflare account for host-cluster tunnels. MUST be the account that
  // owns the tenant-app DNS zone: a CNAME to <id>.cfargotunnel.com only
  // proxies for records in the tunnel's own account. Falls back to
  // CF_ACCOUNT_ID/CF_ACCOUNT_API_TOKEN, which is only correct when the R2
  // account and the zone account are the same.
  CF_TUNNEL_ACCOUNT_ID: z.string().optional(),
  CF_TUNNEL_API_TOKEN: z.string().optional(),
  // CF doesn't publish permission_group ids in static docs; the operator
  // runs GET /accounts/{id}/tokens/permission_groups once and pins
  // the id for "Workers R2 Storage Bucket Item Write" here.
  CF_R2_BUCKET_WRITE_PERMISSION_GROUP_ID: z.string().optional(),

  // Bootstrap-master Tailscale OAuth client. Console uses it to create
  // per-tenant OAuth clients and patch the tailnet ACL when a host
  // cluster registers. Scopes required on the client:
  // auth_keys, oauth_keys, policy_file (read+write). Absent values mean
  // the tunnel/cluster bootstrap routes return 503.
  TAILSCALE_OAUTH_CLIENT_ID: z.string().optional(),
  TAILSCALE_OAUTH_CLIENT_SECRET: z.string().optional(),
  // Tailnet name shown in Tailscale admin -> Settings -> General. Examples:
  // "your-org.github" (GitHub-backed personal tailnet), "example.com".
  TAILSCALE_TAILNET: z.string().optional(),
  // MagicDNS suffix for the platform tailnet (e.g. "tail1234.ts.net" or a
  // vanity name). Distinct from TAILSCALE_TAILNET (API-path identifier).
  // Used to construct FQDN apiserver URLs returned to joining agents so
  // they resolve without depending on Tailscale's search-domain fallback.
  // Read it off any tailnet device: `tailscale status --json | jq -r .MagicDNSSuffix`.
  TAILSCALE_MAGIC_DNS_SUFFIX: z.string().optional(),
  // Tenant subdomain provisioning (Cloudflare DNS). On tenant create the
  // server provisions <subdomain>.<TENANT_SUBDOMAIN_ZONE> as a CNAME to
  // TENANT_SUBDOMAIN_CNAME_TARGET. Absent values disable the feature
  // (tenant create still succeeds; DNS sync becomes a no-op).
  //   TENANT_SUBDOMAIN_ZONE         apex of the zone, e.g. "example.com"
  //   TENANT_SUBDOMAIN_ZONE_ID      CF zone id for that zone
  //   TENANT_SUBDOMAIN_CNAME_TARGET CNAME target, e.g. "example.com"
  //   CLOUDFLARE_API_TOKEN          shared with tenant-domain-sync; DNS-edit scope on the zone
  TENANT_SUBDOMAIN_ZONE: z.string().optional(),
  TENANT_SUBDOMAIN_ZONE_ID: z.string().optional(),
  TENANT_SUBDOMAIN_CNAME_TARGET: z.string().optional(),

  // Zone deployed tenant apps get their public Ingress host under. App hosts
  // nest under the per-tenant label: <svc>-<project>-<org>.<tenant>.example.com.
  // One cluster per tenant, so the console provisions a per-tenant wildcard A
  // record `*.<tenant>.<zone>` -> that cluster's node ExternalIPs at handback
  // (see host-cluster-app-dns.service). A single flat `*.<zone>` would misroute
  // every tenant to one cluster's IPs. Distinct from TENANT_SUBDOMAIN_ZONE
  // (reseller portal). Unset falls back to TENANT_APP_ZONE_DEFAULT.
  //   TENANT_APP_ZONE     apex of the zone, e.g. "example.com"
  //   TENANT_APP_ZONE_ID  CF zone id for that zone; absent disables the wildcard
  //                       DNS sync (handback still succeeds, sync becomes a no-op)
  //   CLOUDFLARE_API_TOKEN  shared with tenant-subdomain-sync; DNS-edit scope
  TENANT_APP_ZONE: z.string().optional(),
  TENANT_APP_ZONE_ID: z.string().optional(),

  // DCV method for BYO service custom domains registered as Cloudflare-for-SaaS
  // custom hostnames. "delegated" (default): one-time _acme-challenge CNAME to
  // CF's delegation zone, then CF auto-renews forever. "txt": per-cert TXT the
  // customer re-adds each issuance (fallback when they won't delegate). Both map
  // to CF ssl.method "txt" today (dcvMethodToCfSslMethod in the cloudflare
  // client); the knob exists because Delegated-DCV pricing is tier-dependent.
  // Has a default, so no fail-close guard is required.
  SERVICE_CUSTOM_DOMAIN_DCV_METHOD: z
    .enum(SERVICE_CUSTOM_DOMAIN_DCV_METHODS)
    .default(SERVICE_CUSTOM_DOMAIN_DCV_METHODS.DELEGATED),

  // The stable, proxied hostname a customer points their BYO custom domain at
  // (their `app.customer.com CNAME <target>`). Published + set up as an ops
  // prereq on TENANT_APP_ZONE (e.g. "cname.example.com"). Absent = the
  // domains status view omits the routing CNAME record (DCV records still
  // shown); registration itself still works.
  SERVICE_CUSTOM_DOMAIN_CNAME_TARGET: z.string().optional(),

  // Max active BYO custom domains one tenant may attach across all its
  // workspaces. Anti-abuse cap enforced validate-before-create, so a failed
  // attempt never reaches the edge provider. Flat platform default today; a
  // per-tier entitlement replaces it later (tracked as a follow-up). Has a
  // default, so no fail-close guard is required.
  SERVICE_CUSTOM_DOMAIN_MAX_PER_TENANT: z.coerce
    .number()
    .int()
    .min(1)
    .default(10),

  // Let's Encrypt account email for the built-in cert-manager core component.
  // Used only for ACME account registration + expiry notices (LE never
  // verifies it), so a platform default lets cert-manager install with no
  // per-cluster input. Override per environment via env.
  PLATFORM_ACME_EMAIL: z
    .string()
    .email()
    .default(`acme@${PLATFORM_ROOT_DOMAIN}`),

  // Cloudflare API token with Zone:DNS:Edit + Zone:Zone:Read on the app zone.
  // Shared by the wildcard app-DNS sync, tenant-subdomain sync, and (now) the
  // cert-manager DNS-01 solver (handed to the core addon, which writes it into a
  // Secret in the target cluster). Absent disables DNS-01 issuance: cert-manager
  // installs the HTTP-01 issuers only and app TLS falls back to HTTP-01.
  CLOUDFLARE_API_TOKEN: z.string().optional(),

  // Account-scoped Cloudflare token for everything the console provisions
  // against its own account and never hands out. Consolidates two account
  // concerns into one credential (kept SEPARATE from the zone-scoped
  // CLOUDFLARE_API_TOKEN, which is copied into tenant clusters for DNS-01 and
  // must stay narrow). Required permission groups:
  //   - Cloudflare Tunnel:Write          reachMode=tunnel: create/configure/
  //                                       delete the cfd_tunnel + connector token
  //   - Workers R2 Storage:Write         managed object-store: create buckets
  //   - Workers R2 Storage Bucket Item:Write  delegated to per-bucket tokens
  //   - Account API Tokens:Write         issue/revoke per-bucket scoped R2 tokens
  // Absent disables tunnel provisioning (tunnel-mode host stays inert, doctor
  // flags it) and platform-mode object-store provisioning.
  CF_ACCOUNT_API_TOKEN: z.string().optional(),

  // Durable execution for background work that must outlive an api restart
  // (readiness watchers, deploy apply, managed-service provisioning). An
  // absent engine URL or key selects the "inline" dispatcher adapter, which
  // keeps today's fire-and-forget behaviour - so unset is a working
  // configuration rather than a degraded one, and clearing these two is the
  // rollback path if the engine misbehaves.
  DURATON_ENGINE_URL: z.string().url().optional(),
  DURATON_API_KEY: z.string().optional(),
  DURATON_APP: z.string().default("stackberth-console"),
});

type EnvConfig = z.infer<typeof envSchema>;

function parseEnv<T extends z.ZodType>(schema: T): z.infer<T> {
  const parsed = schema.safeParse(process.env);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .map((i) => `  ${i.path.join(".")}: ${i.message}`)
    .join("\n");
  throw new Error(`invalid env config:\n${issues}`);
}

// The console provider writes sign-in codes to the log, so anyone who can read
// the log can sign in as anyone.
function assertMailIsSafe(env: EnvConfig): void {
  if (process.env.NODE_ENV !== "production") return;
  if (env.MAIL_PROVIDER !== MAIL_PROVIDER.console) return;
  if (env.ALLOW_CONSOLE_MAIL) return;
  throw new Error(
    "MAIL_PROVIDER=console prints sign-in codes to the log. Set MAIL_PROVIDER to smtp, ses or cloudflare, or set ALLOW_CONSOLE_MAIL=true for a local trial.",
  );
}

let cached: EnvConfig | null = null;

export function loadConfig(): EnvConfig {
  if (cached) return cached;
  const parsed = parseEnv(envSchema);
  assertMailIsSafe(parsed);
  cached = parsed;
  return cached;
}

export const config = new Proxy({} as EnvConfig, {
  get(_target, prop) {
    return loadConfig()[prop as keyof EnvConfig];
  },
});

// Reads and validates only the named keys, so a module can be used on its own
// without the settings of the whole platform being present.
export function pickConfig<K extends keyof EnvConfig>(
  keys: readonly K[],
): Pick<EnvConfig, K> {
  const read = (key: K) =>
    parseEnv(z.object({ [key]: envSchema.shape[key] }))[key];
  return new Proxy({} as Pick<EnvConfig, K>, {
    get(_target, prop) {
      const key = keys.find((k) => k === prop);
      return key === undefined ? undefined : read(key);
    },
  });
}
