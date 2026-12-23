// MCP platform read tools: managed services / clusters / templates /
// credentials / github over the live transport. Seeds a managed service,
// cluster, template (+version+instance) and a GitHub App credential in org A
// (+ a managed service in org B for isolation), selects A, then exercises the
// pure-DB read tools and asserts: results are workspace-scoped (org B excluded),
// infra internals are curated out (managed-service spec + rotation state,
// cluster host namespace / vcluster name / kubeconfig ref, template-version
// spec, instance overrides + injected env), and provider credentials return
// metadata only (no encrypted payload, no installation id, no plaintext).
// The live-network tools (get_cluster ArgoCD refresh, list_github_repos /
// list_github_branches Octokit calls) are exercised in the live walk, not here.
// Idempotent. Needs DATABASE_URL + STACKBERTH_CREDENTIALS_ENC_KEY (in api container).

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import {
  CREDENTIAL_AUTH_METHOD,
  PROVIDER_KIND,
} from "@aliturki/stackberth-common/schemas";
import {
  closeDb,
  getDb,
  providerCredentialRepository,
} from "@aliturki/stackberth-db";
import {
  cluster,
  environment,
  managedService,
  member,
  oauthAccessToken,
  organization,
  project,
  providerCredentials,
  template,
  templateInstance,
  templateVersion,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-plat-user";
const OA = "smoke-mcp-plat-org-a";
const OB = "smoke-mcp-plat-org-b";
const TOKEN = "smoke-mcp-plat-token";
const P = "smoke-mcp-plat-project";
const E = "smoke-mcp-plat-env";
const MS = "smoke-mcp-plat-managed";
const MS_OTHER = "smoke-mcp-plat-managed-other";
const CL = "smoke-mcp-plat-cluster";
const T = "smoke-mcp-plat-template";
const TV = "smoke-mcp-plat-template-version";
const TI = "smoke-mcp-plat-template-instance";

const SECRET_NS = "tenant-secret-namespace";
const SECRET_CONN = "postgres://user:secret@host/db";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(templateInstance).where(eq(templateInstance.id, TI));
  await db.delete(templateVersion).where(eq(templateVersion.id, TV));
  await db.delete(template).where(eq(template.id, T));
  await db.delete(cluster).where(eq(cluster.id, CL));
  for (const id of [MS, MS_OTHER]) {
    await db.delete(managedService).where(eq(managedService.id, id));
  }
  await db.delete(environment).where(eq(environment.id, E));
  await db.delete(project).where(eq(project.id, P));
  await db.delete(providerCredentials).where(eq(providerCredentials.orgId, OA));
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  for (const id of [OA, OB]) {
    await db.delete(organization).where(eq(organization.id, id));
  }
  await db.delete(user).where(eq(user.id, UID));
}

async function seed(): Promise<void> {
  const now = new Date();
  await db
    .insert(user)
    .values({
      id: UID,
      name: UID,
      email: `${UID}@x.test`,
      emailVerified: true,
      role: "user",
    })
    .onConflictDoNothing();
  await db
    .insert(organization)
    .values(
      [OA, OB].map((id) => ({
        id,
        name: id,
        slug: id,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(member)
    .values(
      [OA, OB].map((org) => ({
        id: `${UID}-${org}`,
        userId: UID,
        organizationId: org,
        role: "member",
        createdAt: now,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: "smoke-mcp-plat-tokrow",
      accessToken: TOKEN,
      refreshToken: `${TOKEN}-refresh`,
      accessTokenExpiresAt: new Date(now.getTime() + 3_600_000),
      refreshTokenExpiresAt: new Date(now.getTime() + 86_400_000),
      clientId: null,
      userId: UID,
      scopes: MCP_SCOPES.read,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(project)
    .values({
      id: P,
      organizationId: OA,
      slug: P,
      displayName: "Platform Project",
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(environment)
    .values({
      id: E,
      projectId: P,
      slug: "production",
      displayName: "Production",
      isProduction: true,
    })
    .onConflictDoNothing();
  await db
    .insert(managedService)
    .values([
      {
        id: MS,
        organizationId: OA,
        projectId: P,
        environmentId: E,
        kind: "postgres",
        slug: "main-db",
        displayName: "Main DB",
        spec: { namespace: SECRET_NS, connectionString: SECRET_CONN },
        status: "healthy",
        passwordRotation: { state: "idle", secretResourceVersion: "99999" },
      },
      {
        id: MS_OTHER,
        organizationId: OB,
        projectId: P,
        environmentId: E,
        kind: "postgres",
        slug: "other-db",
        displayName: "Other Org DB",
        spec: { namespace: SECRET_NS },
        status: "healthy",
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(cluster)
    .values({
      id: CL,
      organizationId: OA,
      slug: "main-cluster",
      displayName: "Main Cluster",
      kind: "vcluster",
      tier: "hobby",
      hostNamespace: SECRET_NS,
      vclusterName: "vc-secret-name",
      status: "ready",
      kubeconfigSecretRef: "vc-secret-kubeconfig",
      securityTemplateRevision: "rev-secret",
    })
    .onConflictDoNothing();
  await db
    .insert(template)
    .values({
      id: T,
      organizationId: OA,
      slug: "redpanda",
      displayName: "Redpanda",
      category: "streaming",
      visibility: "private",
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(templateVersion)
    .values({
      id: TV,
      templateId: T,
      version: "1.0.0",
      spec: { chart: "secret-chart", values: { rootPassword: "leak" } },
      publishedAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(templateInstance)
    .values({
      id: TI,
      organizationId: OA,
      projectId: P,
      environmentId: E,
      templateId: T,
      templateVersionId: TV,
      slug: "redpanda-prod",
      displayName: "Redpanda Prod",
      overrides: { password: "override-leak" },
      injectedEnv: [{ key: "REDPANDA_URL", value: "secret-injected" }],
      status: "healthy",
    })
    .onConflictDoNothing();
  await providerCredentialRepository.create({
    orgId: OA,
    kind: PROVIDER_KIND.GITHUB,
    label: "acme-org",
    account: "acme",
    authMethod: CREDENTIAL_AUTH_METHOD.GITHUB_APP_INSTALLATION,
    payload: {
      kind: "github-app-installation",
      installationId: 987654321,
      accountLogin: "acme",
      accountType: "Organization",
      accountId: 42,
      repoSelection: "all",
    },
  });
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const body = (await res.json()) as {
    result?: { content?: Array<{ text?: string }> };
  };
  return JSON.parse(body.result?.content?.[0]?.text ?? "{}");
}

function serialized(value: unknown): string {
  return JSON.stringify(value);
}

function keysDeep(value: unknown): Set<string> {
  const keys = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const item of v) walk(item);
    } else if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v)) {
        keys.add(k);
        walk(child);
      }
    }
  };
  walk(value);
  return keys;
}

async function main(): Promise<void> {
  await cleanup();
  await seed();
  await call("select_workspace", { organizationId: OA });

  const managed = (await call("list_managed_services", {})) as {
    managedServices: Array<{ id: string }>;
  };
  const managedIds = managed.managedServices.map((m) => m.id);
  assert(
    managedIds.includes(MS),
    "list_managed_services returns the workspace's managed service",
  );
  assert(
    !managedIds.includes(MS_OTHER),
    "list_managed_services excludes a managed service from another org",
  );
  const managedKeys = keysDeep(managed);
  assert(
    !managedKeys.has("spec") && !managedKeys.has("passwordRotation"),
    "list_managed_services curates out the provisioning spec + rotation state",
  );
  assert(
    !serialized(managed).includes(SECRET_NS) &&
      !serialized(managed).includes(SECRET_CONN),
    "list_managed_services leaks neither the namespace nor the connection string",
  );

  const gotManaged = await call("get_managed_service", {
    managedServiceId: MS,
  });
  assert(
    !keysDeep(gotManaged).has("spec") &&
      !serialized(gotManaged).includes(SECRET_CONN),
    "get_managed_service curates the spec and never returns the connection string",
  );

  const clusters = (await call("list_clusters", {})) as {
    clusters: Array<{ id: string }>;
  };
  assert(
    clusters.clusters.some((c) => c.id === CL),
    "list_clusters returns the workspace's cluster",
  );
  const clusterKeys = keysDeep(clusters);
  assert(
    !clusterKeys.has("hostNamespace") &&
      !clusterKeys.has("vclusterName") &&
      !clusterKeys.has("kubeconfigSecretRef") &&
      !clusterKeys.has("securityTemplateRevision"),
    "list_clusters curates out host namespace / vcluster name / kubeconfig ref / security revision",
  );

  const templates = (await call("list_templates", {})) as {
    templates: Array<{ id: string }>;
  };
  assert(
    templates.templates.some((t) => t.id === T),
    "list_templates returns the workspace's template",
  );

  const gotTemplate = (await call("get_template", { templateId: T })) as {
    id: string;
  };
  assert(gotTemplate.id === T, "get_template returns the template");

  const versions = (await call("list_template_versions", {
    templateId: T,
  })) as { versions: Array<{ id: string }> };
  assert(
    versions.versions.some((v) => v.id === TV),
    "list_template_versions returns the template's version",
  );
  assert(
    !keysDeep(versions).has("spec"),
    "list_template_versions curates out the Helm chart spec",
  );

  const instances = (await call("list_template_instances", {
    projectId: P,
  })) as { instances: Array<{ id: string }> };
  assert(
    instances.instances.some((i) => i.id === TI),
    "list_template_instances returns the project's instance",
  );
  const instanceKeys = keysDeep(instances);
  assert(
    !instanceKeys.has("overrides") && !instanceKeys.has("injectedEnv"),
    "list_template_instances curates out overrides + injected env",
  );

  const gotInstance = await call("get_template_instance", { instanceId: TI });
  assert(
    !keysDeep(gotInstance).has("overrides") &&
      !keysDeep(gotInstance).has("injectedEnv"),
    "get_template_instance curates out overrides + injected env",
  );

  const creds = (await call("list_credentials", {})) as {
    credentials: Array<{ label: string; kind: string }>;
  };
  assert(
    creds.credentials.some((c) => c.label === "acme-org"),
    "list_credentials returns the workspace's credential",
  );
  const credKeys = keysDeep(creds);
  assert(
    !credKeys.has("payloadEncryptedB64") &&
      !credKeys.has("installationId") &&
      !credKeys.has("accountId"),
    "list_credentials returns metadata only (no encrypted payload, no installation id)",
  );
  assert(
    !serialized(creds).includes("987654321"),
    "list_credentials never leaks the numeric installation id",
  );

  const installs = (await call("list_github_installations", {})) as {
    installations: Array<{ label: string }>;
  };
  assert(
    installs.installations.some((i) => i.label === "acme-org"),
    "list_github_installations returns the connected installation",
  );
  assert(
    !serialized(installs).includes("987654321") &&
      !keysDeep(installs).has("payloadEncryptedB64"),
    "list_github_installations returns metadata only (no numeric installation id, no payload)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-platform-tools smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
