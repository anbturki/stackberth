// MCP secret-leak + error-masking. Two guarantees:
//   1. Secrets never cross the wire. A seeded provider credential carries a
//      recognizable marker in its encrypted payload column; list_credentials
//      returns metadata only - the marker, the payload column, and any `payload`
//      key are all absent. And get_managed_service_credentials (the one tool that
//      returns live connection strings) is write-gated, so a read token is refused
//      before it ever reaches the secret.
//   2. Error masking. An unexpected domain error (a not-found) is masked to a
//      generic line - the internal message ("Project not found") and the offending
//      id never reach the client - while a capability refusal passes through
//      verbatim (the actionable, secret-free class of error the client SHOULD see).
// Idempotent: seeds by stable id, cleans by cascade. Needs DATABASE_URL.

import {
  MCP_SCOPES,
  PLATFORM_TENANT_ID,
} from "@aliturki/stackberth-common/constants";
import { closeDb, getDb } from "@aliturki/stackberth-db";
import {
  mcpWorkspaceSelection,
  member,
  oauthAccessToken,
  organization,
  providerCredentials,
  user,
} from "@aliturki/stackberth-db/schema";
import { eq } from "drizzle-orm";

const BASE = process.env.CONSOLE_API_BASE_URL ?? "http://localhost:3601";

const UID = "smoke-mcp-leak-user";
const OA = "smoke-mcp-leak-org";
const READ_TOKEN = "smoke-mcp-leak-read-token";
const CREDENTIAL_ID = "smoke-mcp-leak-credential";
const SECRET_MARKER = "SMOKELEAKMARKERdeadbeefcafe1234567890";
const GENERIC_ERROR = "The operation could not be completed.";
const CAPABILITY_ERROR = `This operation requires the '${MCP_SCOPES.write}' capability.`;
const BOGUS_PROJECT_ID = "smoke-mcp-leak-bogus-project-id";

const db = getDb();

async function cleanup(): Promise<void> {
  await db
    .delete(providerCredentials)
    .where(eq(providerCredentials.id, CREDENTIAL_ID));
  await db
    .delete(mcpWorkspaceSelection)
    .where(eq(mcpWorkspaceSelection.userId, UID));
  await db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, UID));
  await db.delete(member).where(eq(member.userId, UID));
  await db.delete(organization).where(eq(organization.id, OA));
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
    .values({
      id: OA,
      name: OA,
      slug: OA,
      tenantId: PLATFORM_TENANT_ID,
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(member)
    .values({
      id: `${UID}-${OA}`,
      userId: UID,
      organizationId: OA,
      role: "member",
      createdAt: now,
    })
    .onConflictDoNothing();
  await db
    .insert(oauthAccessToken)
    .values({
      id: "smoke-mcp-leak-tokrow",
      accessToken: READ_TOKEN,
      refreshToken: `${READ_TOKEN}-refresh`,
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
    .insert(mcpWorkspaceSelection)
    .values({ userId: UID, organizationId: OA })
    .onConflictDoNothing();
  await db
    .insert(providerCredentials)
    .values({
      id: CREDENTIAL_ID,
      orgId: OA,
      kind: "github",
      label: "Smoke Leak Credential",
      account: "smoke-leak-account",
      authMethod: "api-key",
      payloadEncryptedB64: SECRET_MARKER,
      status: "unverified",
    })
    .onConflictDoNothing();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}

async function call(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ raw: string; error?: string; isError: boolean }> {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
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
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
  };
  const raw = body.result?.content?.[0]?.text ?? "{}";
  const parsed = JSON.parse(raw) as { error?: string };
  return { raw, error: parsed.error, isError: body.result?.isError === true };
}

async function main(): Promise<void> {
  await cleanup();
  await seed();

  const creds = await call(READ_TOKEN, "list_credentials", {});
  const parsed = JSON.parse(creds.raw) as {
    credentials: Array<{ id: string }>;
  };
  assert(
    !creds.isError && parsed.credentials.some((c) => c.id === CREDENTIAL_ID),
    "list_credentials returns the seeded credential as metadata",
  );
  assert(
    !creds.raw.includes(SECRET_MARKER),
    "list_credentials never echoes the encrypted payload marker",
  );
  assert(
    !creds.raw.includes("payloadEncryptedB64") &&
      !creds.raw.includes("payload"),
    "list_credentials carries no payload column at all",
  );

  const gated = await call(READ_TOKEN, "get_managed_service_credentials", {
    managedServiceId: "smoke-mcp-leak-any-id",
  });
  assert(
    gated.isError && gated.error === CAPABILITY_ERROR,
    "get_managed_service_credentials is write-gated: a read token is refused before reaching any secret",
  );

  const masked = await call(READ_TOKEN, "get_project", {
    projectId: BOGUS_PROJECT_ID,
  });
  assert(
    masked.isError && masked.error === GENERIC_ERROR,
    "an unexpected domain error is masked to a generic line",
  );
  assert(
    !masked.raw.includes("not found") &&
      !masked.raw.includes("Project") &&
      !masked.raw.includes(BOGUS_PROJECT_ID),
    "the masked error leaks neither the internal message nor the offending id",
  );
}

let ok = true;
try {
  await main();
  console.log("mcp-secret-leak smoke: PASS");
} catch (err) {
  ok = false;
  console.error(err);
} finally {
  await cleanup();
  await closeDb();
}
process.exit(ok ? 0 : 1);
