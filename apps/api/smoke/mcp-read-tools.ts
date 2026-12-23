// MCP read tools: projects / services / builds / deploys / env-vars over
// the live transport. Seeds a full resource tree in org A (+ a project in org B
// for isolation), selects A, then exercises every read tool and asserts: the
// results are workspace-scoped (org B's project is absent), infra internals are
// curated out (k8s namespace/job, deploy spec, step log bytes), and secret env
// vars are masked. Idempotent. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  buildJob,
  buildStep,
  environment,
  member,
  oauthAccessToken,
  organization,
  project,
  projectEnvVar,
  service,
  serviceDeploy,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-read-user";
const OA = "smoke-mcp-read-org-a";
const OB = "smoke-mcp-read-org-b";
const TOKEN = "smoke-mcp-read-token";
const P = "smoke-mcp-read-project";
const P_OTHER = "smoke-mcp-read-project-other";
const E = "smoke-mcp-read-env";
const S = "smoke-mcp-read-service";
const B = "smoke-mcp-read-build";
const ST = "smoke-mcp-read-step";
const D = "smoke-mcp-read-deploy";
const EV = "smoke-mcp-read-envvar";

const db = getDb();

async function cleanup(): Promise<void> {
  await db.delete(buildStep).where(eq(buildStep.id, ST));
  await db.delete(buildJob).where(eq(buildJob.id, B));
  await db.delete(serviceDeploy).where(eq(serviceDeploy.id, D));
  await db.delete(projectEnvVar).where(eq(projectEnvVar.id, EV));
  await db.delete(service).where(eq(service.id, S));
  await db.delete(environment).where(eq(environment.id, E));
  for (const id of [P, P_OTHER]) {
    await db.delete(project).where(eq(project.id, id));
  }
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
    .values([
      {
        id: OA,
        name: "Read Org A",
        slug: OA,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      },
      {
        id: OB,
        name: "Read Org B",
        slug: OB,
        tenantId: PLATFORM_TENANT_ID,
        createdAt: now,
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(member)
    .values([
      {
        id: `${UID}-${OA}`,
        userId: UID,
        organizationId: OA,
        role: "member",
        createdAt: now,
      },
      {
        id: `${UID}-${OB}`,
        userId: UID,
        organizationId: OB,
        role: "member",
        createdAt: now,
      },
    ])
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: "smoke-mcp-read-tokrow",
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
    .values([
      {
        id: P,
        organizationId: OA,
        slug: P,
        displayName: "Read Project",
        createdBy: UID,
      },
      {
        id: P_OTHER,
        organizationId: OB,
        slug: P_OTHER,
        displayName: "Other-Org Project",
        createdBy: UID,
      },
    ])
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
    .insert(service)
    .values({
      id: S,
      organizationId: OA,
      projectId: P,
      slug: S,
      displayName: "Read Service",
      createdBy: UID,
    })
    .onConflictDoNothing();
  await db
    .insert(buildJob)
    .values({
      id: B,
      organizationId: OA,
      serviceId: S,
      environmentId: E,
      dockerfilePath: "Dockerfile",
      buildContext: ".",
      status: "succeeded",
      triggeredBy: UID,
      k8sJobName: "build-secret-jobname",
      k8sNamespace: "tenant-secret-namespace",
      queuedAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(buildStep)
    .values({
      id: ST,
      buildJobId: B,
      ordinal: 1,
      name: "build",
      status: "succeeded",
      logBytes: "SECRET LOG CONTENT that must not appear in list_build_steps",
    })
    .onConflictDoNothing();
  await db
    .insert(serviceDeploy)
    .values({
      id: D,
      organizationId: OA,
      slug: S,
      kind: "namespace",
      spec: {
        secretConfig: "must-not-leak",
        namespace: "tenant-secret-namespace",
      },
      status: "succeeded",
      serviceId: S,
      environmentId: E,
    })
    .onConflictDoNothing();
  await db
    .insert(projectEnvVar)
    .values({
      id: EV,
      projectId: P,
      key: "API_SECRET",
      valueCt: Buffer.from("dummy-ciphertext"),
      isSecret: true,
    })
    .onConflictDoNothing();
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

  const projects = (await call("list_projects", {})) as {
    projects: Array<{ id: string }>;
  };
  const projectIds = projects.projects.map((p) => p.id);
  assert(
    projectIds.includes(P),
    "list_projects returns the workspace's project",
  );
  assert(
    !projectIds.includes(P_OTHER),
    "list_projects excludes a project from an org that is not the active workspace",
  );

  const got = (await call("get_project", { projectId: P })) as {
    project: { id: string };
    environments: Array<{ id: string }>;
  };
  assert(
    got.project.id === P && got.environments.some((e) => e.id === E),
    "get_project returns the project with its environments",
  );

  const envs = (await call("list_environments", { projectId: P })) as {
    environments: Array<{ id: string }>;
  };
  assert(
    envs.environments.some((e) => e.id === E),
    "list_environments returns the project's environment",
  );

  const services = (await call("list_services", { projectId: P })) as {
    services: Array<{ id: string }>;
  };
  assert(
    services.services.some((s) => s.id === S),
    "list_services returns the project's service",
  );

  const svc = (await call("get_service", { serviceId: S })) as { id: string };
  assert(svc.id === S, "get_service returns the service");

  // get_service_status is a live k8s runtime call (getInstanceSnapshot); it needs a
  // real deployed service + reachable cluster, so it is exercised in the
  // live integration, not against these DB-only fixtures.

  const builds = (await call("list_builds", { serviceId: S })) as {
    builds: Array<{ id: string }>;
  };
  assert(
    builds.builds.some((b) => b.id === B),
    "list_builds returns the service's build",
  );
  const buildKeys = keysDeep(builds);
  assert(
    !buildKeys.has("k8sNamespace") && !buildKeys.has("k8sJobName"),
    "list_builds curates out the k8s namespace + job name",
  );

  const build = (await call("get_build", { buildId: B })) as { id: string };
  assert(build.id === B, "get_build returns the build");

  const steps = (await call("list_build_steps", { buildId: B })) as {
    steps: Array<{ id: string }>;
  };
  assert(
    steps.steps.some((s) => s.id === ST),
    "list_build_steps returns the build's steps",
  );
  assert(
    !keysDeep(steps).has("logBytes"),
    "list_build_steps does not dump captured step log bytes",
  );

  const deploys = (await call("list_deploys", { serviceId: S })) as {
    deploys: Array<{ id: string }>;
  };
  assert(
    deploys.deploys.some((d) => d.id === D),
    "list_deploys returns the service's deploy",
  );
  assert(
    !keysDeep(deploys).has("spec"),
    "list_deploys curates out the jsonb deploy spec",
  );

  const envVars = (await call("list_env_vars", {
    level: "project",
    targetId: P,
  })) as {
    envVars: Array<{ key: string; value: string | null; isSecret: boolean }>;
  };
  const secret = envVars.envVars.find((v) => v.key === "API_SECRET");
  assert(
    secret?.isSecret === true && secret?.value === null,
    "list_env_vars masks secret values (value is null)",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-read-tools smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
